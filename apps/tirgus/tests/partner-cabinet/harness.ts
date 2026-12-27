import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CabinetAction, Snapshot } from "../../lib/partner-cabinet/contract";

// Playwright config runs separately; block network in each importing test worker too.
globalThis.fetch = async () => { throw new Error("Isolated cabinet harness forbids network access"); };

export const ids = {
  alice: "10000000-0000-4000-8000-000000000011",
  bob: "10000000-0000-4000-8000-000000000012",
  admin: "10000000-0000-4000-8000-000000000013",
  unconfirmed: "10000000-0000-4000-8000-000000000014",
  spoof: "10000000-0000-4000-8000-000000000015",
} as const;
export type Identity = keyof typeof ids | "anon" | "service_role" | "public";
export const repositoryRoot = resolve(__dirname, "../../../..");
export const migrationPath = resolve(repositoryRoot, "supabase/migrations/202612260002_partner_cabinet.sql");
const migration = (name: string) => readFileSync(resolve(repositoryRoot, "supabase/migrations", name), "utf8");

/** One PGlite connection is deliberately sequential; this cannot certify concurrency. */
export async function cabinetDatabase(options: { migrationPath?: string; baselineOnly?: boolean; broadStoragePolicy?: boolean } = {}) {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE ROLE cabinet_public_probe NOLOGIN;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(
        id uuid PRIMARY KEY,
        email text UNIQUE,
        email_confirmed_at timestamptz,
        raw_app_meta_data jsonb NOT NULL DEFAULT '{}',
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'
      );
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
      $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(auth.jwt()->>'sub','')::uuid
      $$;
      GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role,cabinet_public_probe;
      GRANT EXECUTE ON FUNCTION auth.jwt(),auth.uid() TO PUBLIC;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;
      CREATE SCHEMA storage;
      CREATE TABLE storage.buckets(
        id text PRIMARY KEY,name text NOT NULL,public boolean NOT NULL DEFAULT false,
        file_size_limit bigint,allowed_mime_types text[]
      );
      CREATE TABLE storage.objects(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text REFERENCES storage.buckets(id),name text,owner uuid,
        owner_id text,metadata jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now(),UNIQUE(bucket_id,name)
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
      GRANT ALL ON storage.buckets,storage.objects TO anon,authenticated,service_role;
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]
      $$;
    `);
    if (options.broadStoragePolicy) {
      await db.exec("CREATE POLICY fixture_existing_broad ON storage.objects FOR ALL TO PUBLIC USING(true) WITH CHECK(true)");
    }
    for (const [name, id] of Object.entries(ids)) {
      await db.query(
        "INSERT INTO auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)",
        [id, `${name}@cabinet.invalid`, name === "unconfirmed" ? null : "2020-01-01T00:00:00Z",
          JSON.stringify(name === "admin" ? { is_super_admin: true } : {}),
          JSON.stringify({ is_super_admin: true, role: "admin", email_confirmed: true })],
      );
    }
    await db.exec(migration("202612220001_franchise_entry.sql"));
    await db.exec(migration("202612260001_franchise_source.sql"));
    if (!options.baselineOnly) {
      await db.exec(readFileSync(options.migrationPath ?? process.env.CABINET_TEST_MIGRATION ?? migrationPath, "utf8"));
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

/** Always reset role and JWT on success AND failure. Never run this concurrently. */
export async function queryAs<T = Record<string, unknown>>(
  db: PGlite, identity: Identity, sql: string, params: unknown[] = [],
  claims: Record<string, unknown> = {},
) {
  const role = identity === "public" ? "cabinet_public_probe"
    : identity === "anon" || identity === "service_role" ? identity : "authenticated";
  const sub = identity in ids ? ids[identity as keyof typeof ids] : undefined;
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ role, ...(sub ? { sub } : {}), ...claims }),
    ]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const result = await db.query<T>(sql, params);
    await db.exec("COMMIT");
    return result;
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}

export async function rpc<T = unknown>(
  db: PGlite, identity: Identity, name: string, args: unknown[] = [],
) {
  const signatures: Record<string, string[]> = {
    fr_cabinet_ready: [], fr_catalog: [],
    fr_cabinet_snapshot: ["text", "jsonb"],
    fr_cabinet_command: ["text", "jsonb", "uuid", "integer"],
    fr_cabinet_export: ["text", "jsonb", "text"],
  };
  const casts = signatures[name];
  if (!casts || args.length !== casts.length) throw new Error(`Invalid isolated RPC call: ${name}`);
  const params = args.map((arg, i) => casts[i] === "jsonb" ? JSON.stringify(arg) : arg);
  const result = await queryAs<{ value: T }>(
    db, identity, `SELECT public.${name}(${casts.map((cast, i) => `$${i + 1}::${cast}`).join(",")}) AS value`, params,
  );
  return result.rows[0].value;
}
export function command(
  db: PGlite, identity: Identity, action: CabinetAction, payload: Record<string, unknown>,
  expectedRevision = 0, requestId = randomUUID(),
) {
  return rpc<{ replayed: boolean; entityId: string | null; action: CabinetAction }>(
    db, identity, "fr_cabinet_command", [action, payload, requestId, expectedRevision],
  );
}
export function snapshot(db: PGlite, identity: Identity = "admin", scope = identity === "admin" ? "admin" : "partner") {
  return rpc<Snapshot>(db, identity, "fr_cabinet_snapshot", [scope, {}]);
}
export const reason = "Synthetic isolated test evidence";
export function syntheticIban(account: string) {
  const bban = `HABA${account.padStart(13, "0")}`;
  const digits = `${bban}LV00`.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
  return `LV${(BigInt(98) - BigInt(digits) % BigInt(97)).toString().padStart(2, "0")}${bban}`;
}
export const profilePayload = (patch: Record<string, unknown> = {}) => ({
  fullName: "Synthetic Partner", phone: "+37120000000", city: "Test City", partnerType: "person",
  companyName: "", companyRegNo: "", address: "Synthetic street 1", vatPayer: false, vatNo: "",
  iban: "", consent: true, source: "tirgus", ...patch,
});
export const lockerPayload = (patch: Record<string, unknown> = {}) => ({
  name: "Synthetic Locker", city: "Test City", address: "Synthetic street 2",
  description: "", externalId: "", status: "operating", active: true, forSale: true,
  openingBalanceVerified: true, shareTotalBps: 1000, pricePerPercentCents: "10001",
  minShareBps: 1, compartments: 100, palletPlaces: 5, palletPriceCents: "1250",
  extras: [], reason, ...patch,
});
export async function enableCabinet(db: PGlite) {
  const before = await snapshot(db);
  await command(db, "admin", "settings.save", {
    enabled: true, catalogEnabled: true, holdDays: 7, vatBps: 2100,
    requireApproval: false, pendingMaxActive: 3, reason,
  }, before.settings?.revision ?? 0);
}
export async function createProfile(db: PGlite, identity: "alice" | "bob" = "alice", patch: Record<string, unknown> = {}) {
  await command(db, identity, "profile.save", profilePayload(patch));
  const profile = (await snapshot(db, identity)).profile;
  if (!profile) throw new Error("Profile command did not create a snapshot profile");
  return profile;
}
export async function approveProfile(db: PGlite, identity: "alice" | "bob" = "alice") {
  const current = (await snapshot(db, identity)).profile;
  if (!current) throw new Error("Missing synthetic profile");
  await command(db, "admin", "partner.review", {
    id: current.id, status: "approved", idVerified: true,
    idMethod: "Synthetic test review", ndaSignedOn: "2020-01-01", reason,
  }, current.revision);
  return (await snapshot(db, identity)).profile!;
}
export async function createLocker(db: PGlite, patch: Record<string, unknown> = {}) {
  const before = new Set((await snapshot(db)).lockers.map(row => row.id));
  await command(db, "admin", "locker.save", lockerPayload(patch));
  const created = (await snapshot(db)).lockers.find(row => !before.has(row.id));
  if (!created) throw new Error("Locker command did not create a snapshot locker");
  return created;
}
