import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FranchiseApplicationInput } from "../../lib/franchise-contract";
import { FRANCHISE_CONSENT_VERSION } from "../../lib/franchise-contract";

export const franchiseIds = {
  alice: "10000000-0000-4000-8000-000000000011",
  bob: "10000000-0000-4000-8000-000000000012",
  admin: "10000000-0000-4000-8000-000000000013",
};
export const migrationSql = () => readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612220001_franchise_entry.sql"), "utf8");
export const sourceMigrationSql = () => readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612260001_franchise_source.sql"), "utf8");
export const applicationPayload = () => ({
  contactName: "Fixture partner", phone: "+37120000000", city: "Fixture city",
  interest: "new-point", company: "", message: "", consentVersion: FRANCHISE_CONSENT_VERSION,
});
export const applicationBody = (requestId: string, patch: Partial<FranchiseApplicationInput> = {}): FranchiseApplicationInput => ({
  contactName: "Fixture partner", phone: "+37120000000", city: "Fixture city", interest: "new-point",
  company: "", message: "", consent: true, requestId, expectedRevision: 0, ...patch,
});
export async function franchiseDatabase(withSource = true) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;
    INSERT INTO auth.users VALUES('${franchiseIds.alice}'),('${franchiseIds.bob}'),('${franchiseIds.admin}');
  `);
  await db.exec(migrationSql());
  if (withSource) await db.exec(sourceMigrationSql());
  return db;
}
export async function queryAs<T>(db: PGlite, role: "anon" | "authenticated" | "service_role", sql: string, params: unknown[] = []) {
  await db.exec(`BEGIN; SET LOCAL ROLE ${role};`);
  try {
    const result = await db.query<T>(sql, params);
    await db.exec("COMMIT");
    return result;
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}
export async function franchiseDbRpc(db: PGlite, name: string, args: Record<string, unknown> = {}) {
  const operations: Record<string, { sql: string; params: unknown[] }> = {
    marketplace_partner_ready: { sql: "SELECT public.marketplace_partner_ready() AS value", params: [] },
    marketplace_partner_state: { sql: "SELECT public.marketplace_partner_state($1::uuid) AS value", params: [args.p_user_id] },
    marketplace_partner_submit: {
      sql: "SELECT public.marketplace_partner_submit($1::uuid,$2::text,$3::jsonb,$4::uuid,$5::integer) AS value",
      params: [args.p_user_id,args.p_email,JSON.stringify(args.p_payload),args.p_request_id,args.p_expected_revision],
    },
    marketplace_partner_review: {
      sql: "SELECT public.marketplace_partner_review($1::uuid,$2::uuid,$3::text,$4::integer,$5::text,$6::uuid) AS value",
      params: [args.p_actor_id,args.p_application_id,args.p_action,args.p_expected_revision,args.p_reason,args.p_request_id],
    },
    marketplace_partner_list: {
      sql: "SELECT public.marketplace_partner_list($1::timestamptz,$2::uuid) AS value",
      params: [args.p_before ?? null,args.p_before_id ?? null],
    },
  };
  const operation = operations[name];
  if (!operation) throw new Error("Unexpected offline franchise RPC");
  const result = await queryAs<{ value: unknown }>(db, "service_role", operation.sql, operation.params);
  return result.rows[0].value;
}
export async function withFranchiseBackend(
  db: PGlite, run: (calls: Array<{ path: string; body: Record<string, unknown> }>) => Promise<void>,
  options: { unavailable?: boolean; unverified?: boolean; fakeAdmin?: boolean; badProjection?: boolean } = {},
) {
  const original = globalThis.fetch;
  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://example.invalid") throw new Error("Offline franchise backend forbids real services");
    if (url.pathname === "/auth/v1/user") {
      const token = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /i, "");
      const id = token === "alice" || token === "unverified" ? franchiseIds.alice
        : token === "bob" ? franchiseIds.bob : token === "admin" || token === "fake-admin" ? franchiseIds.admin : null;
      if (!id) return Response.json({ message: "Invalid fixture token" }, { status: 401 });
      return Response.json({
        id, email: `${token}@example.invalid`, email_confirmed_at: options.unverified || token === "unverified" ? null : "2020-01-01T00:00:00Z",
        app_metadata: { is_super_admin: token === "admin" && !options.fakeAdmin },
        user_metadata: { is_super_admin: true, role: "partner" },
      });
    }
    if (!url.pathname.startsWith("/rest/v1/rpc/")) throw new Error("Raw table request forbidden");
    const name = url.pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ path: name, body });
    if (options.unavailable) return Response.json({ code: "PGRST202", message: "fixture missing schema" }, { status: 404 });
    try {
      const value = await franchiseDbRpc(db, name, body);
      return Response.json(options.badProjection && name === "marketplace_partner_state" ? { secret: "not-a-state" } : value);
    } catch (error) {
      return Response.json({ code: (error as { code?: string }).code ?? "XX000", message: "Synthetic operation refused" }, { status: 400 });
    }
  };
  try { await run(calls); } finally { globalThis.fetch = original; }
}
