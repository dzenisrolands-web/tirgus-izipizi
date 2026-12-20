import { test, expect } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";

// Synthetic in-memory DB only; no connection strings, disk DBs or production env.
const root = resolve(__dirname, "../../../..");
const folder = resolve(root, "supabase/deployments/order-tracking");
const install = readFileSync(resolve(folder, "install.sql"), "utf8").replace(/\r\n/g, "\n");
const verify = readFileSync(resolve(folder, "verify.sql"), "utf8").replace(/\r\n/g, "\n");
const rollback = readFileSync(resolve(folder, "rollback-empty.sql"), "utf8").replace(/\r\n/g, "\n");
const preflight = readFileSync(resolve(folder, "preflight.sql"), "utf8").replace(/\r\n/g, "\n");
let db: PGlite;
let databaseName: string;
const originalId = "90000000-0000-4000-8000-000000000001";
const originalSellerId = "90000000-0000-4000-8000-000000000002";
function authorize(sql: string, action = "INSTALL_EMPTY_ORDER_TRACKING") {
  return sql.replace("'REPLACE_PROJECT_REF'", "'abcdefghijklmnopqrst'")
    .replace("'REPLACE_DATABASE'", `'${databaseName}'`)
    .replace("'REPLACE_VERIFIED_BACKUP'", "'synthetic-backup-reference'")
    .replace("'REPLACE_SUCCESSFUL_CLONE_REHEARSAL'", "'synthetic-clone-reference'")
    .replace("'NOT_AUTHORIZED'", `'${action}'`);
}
async function reject(sql: string, message: string | RegExp) {
  await expect(db.exec(sql)).rejects.toThrow(message);
  await db.exec("ROLLBACK");
}
async function uninstalled() {
  expect((await db.query("SELECT to_regclass('public.order_tracking_orders') AS tracking")).rows[0])
    .toEqual({ tracking: null });
  expect((await db.query("SELECT to_regnamespace('order_tracking_deploy') AS ledger")).rows[0])
    .toEqual({ ledger: null });
}
async function originalUnchanged() {
  expect((await db.query("SELECT id,status,payment_status,items,seller_ids FROM orders")).rows).toEqual([
    { id: originalId, status: "pending", payment_status: "awaiting", items: [], seller_ids: [originalSellerId] },
  ]);
}
test.beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid; $$;
    CREATE TABLE sellers(id uuid PRIMARY KEY,user_id uuid,name text,farm_name text,home_locker_ids text[]);
    CREATE TABLE orders(id uuid PRIMARY KEY,order_number text UNIQUE,status text,payment_status text,
      created_at timestamptz DEFAULT now(),paid_at timestamptz,items jsonb,seller_ids text[],
      delivery_type text,delivery_info jsonb,locker_code text,seller_confirmations jsonb,buyer_id uuid);
    ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON orders TO authenticated;
    CREATE POLICY fixture_read ON orders FOR SELECT TO authenticated USING(true);
    INSERT INTO orders(id,order_number,status,payment_status,items,seller_ids)
      VALUES('${originalId}','SYNTHETIC-LEGACY','pending','awaiting','[]',ARRAY['${originalSellerId}']::text[]);
  `);
  databaseName = (await db.query<{ name: string }>("SELECT current_database() AS name")).rows[0].name;
});
test.afterEach(async () => { await db?.close(); });
async function preflightReady() {
  return (await db.query<{ ready: boolean; issues: string[] }>(preflight)).rows[0];
}

test("generated SQL is reproducible and has no nested transaction or psql commands", () => {
  execFileSync(process.execPath, [resolve(folder, "generate.mjs"), "--check"], { cwd: root });
  expect(install.match(/^BEGIN;$/gm)).toHaveLength(1);
  expect(install.match(/^COMMIT;$/gm)).toHaveLength(1);
  expect(install).not.toMatch(/^\\/m);
  expect(rollback).not.toMatch(/DROP .* CASCADE;/);
});
test("unmodified operator templates refuse installation and rollback without changing data", async () => {
  await reject(install, "Operator acknowledgments required");
  await uninstalled();
  await reject(rollback, "Operator acknowledgments required");
  await uninstalled();
  await originalUnchanged();
});
test("read-only preflight leaves the production-shaped fixture entirely uninstalled", async () => {
  expect(await preflightReady()).toMatchObject({ ready: true, issues: [] });
  await uninstalled();
  await originalUnchanged();
  expect(preflight).not.toMatch(/LOCK TABLE|CREATE (TABLE|FUNCTION|SCHEMA)|ALTER TABLE/);
});
test("installation verifies inside its transaction, preserves old orders, and supports read-only verification", async () => {
  expect((await preflightReady()).ready).toBe(true);
  await db.exec(authorize(install));
  await db.exec(verify);
  expect((await db.query("SELECT count(*)::int AS count FROM order_tracking_orders")).rows[0]).toEqual({ count: 0 });
  expect((await db.query("SELECT installer_version FROM order_tracking_deploy.installation")).rows[0])
    .toEqual({ installer_version: "tracking-deploy-v3" });
  expect((await db.query(`SELECT format_type(atttypid,atttypmod) AS type FROM pg_attribute
    WHERE attrelid='orders'::regclass AND attname='seller_ids'`)).rows[0]).toEqual({ type: "text[]" });
  await originalUnchanged();
});
for (const [name, mutation, message] of [
  ["missing base column", "ALTER TABLE sellers DROP COLUMN home_locker_ids", "Base schema mismatch"],
  ["wrong base type", "ALTER TABLE orders ALTER COLUMN items TYPE text USING items::text", "Base schema mismatch"],
  ["non-production UUID seller array", "ALTER TABLE orders ALTER COLUMN seller_ids TYPE uuid[] USING seller_ids::uuid[]", "Base schema mismatch"],
  ["scalar seller IDs", "ALTER TABLE orders ALTER COLUMN seller_ids TYPE text USING array_to_string(seller_ids,',')", "Base schema mismatch"],
  ["numeric seller array", "ALTER TABLE orders ALTER COLUMN seller_ids TYPE integer[] USING ARRAY[1]", "Base schema mismatch"],
  ["missing application role", "DROP ROLE service_role", "Missing required application roles"],
  ["RLS disabled", "ALTER TABLE orders DISABLE ROW LEVEL SECURITY", "Existing orders RLS"],
  ["missing permissive read policy", "DROP POLICY fixture_read ON orders", "Existing orders RLS"],
  ["partial tracking table", "CREATE TABLE order_tracking_collision(id integer)", "Existing or partial tracking"],
  ["partial tracking function", "CREATE FUNCTION order_tracking_collision() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$", "Existing or partial tracking"],
  ["browser bypasses RLS", "ALTER ROLE anon BYPASSRLS", "Browser roles must not bypass RLS"],
  ["browser schema CREATE", "GRANT CREATE ON SCHEMA public TO anon", "Browser roles must not CREATE"],
]) test(`preflight refuses ${name} before persistent installation`, async () => {
  await db.exec(mutation);
  expect((await preflightReady()).ready).toBe(false);
  await reject(authorize(install), message);
  await uninstalled();
});
test("wrong target database acknowledgment is refused", async () => {
  await reject(authorize(install).replace(`'${databaseName}'`, "'not-this-database'"), "Operator acknowledgments");
  await uninstalled();
});
test("duplicate install refuses without changing the installed catalog or legacy data", async () => {
  await db.exec(authorize(install));
  const before = (await db.query("SELECT catalog_baseline FROM order_tracking_deploy.installation")).rows;
  await reject(authorize(install), "Existing or partial tracking");
  expect((await db.query("SELECT catalog_baseline FROM order_tracking_deploy.installation")).rows).toEqual(before);
  await db.exec(verify);
  await originalUnchanged();
});
test("normalizes permissive Supabase-style default function and table grants", async () => {
  await db.exec(`
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role,anon,authenticated;
  `);
  await db.exec(authorize(install));
  await db.exec(verify);
  expect((await db.query(`SELECT has_function_privilege('service_role','order_tracking_emit(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') AS allowed`)).rows[0])
    .toEqual({ allowed: false });
});
for (const [name, mutation, message] of [
  ["function grant", "GRANT EXECUTE ON FUNCTION order_tracking_transition(uuid,uuid,integer,jsonb) TO anon", "EXECUTE privilege mismatch"],
  ["column grant", "GRANT SELECT(locker_code) ON order_tracking_shipments TO anon", "Column grant leakage"],
  ["table RLS", "ALTER TABLE order_tracking_shipments DISABLE ROW LEVEL SECURITY", "ownership/RLS mismatch"],
  ["orders RLS", "ALTER TABLE orders DISABLE ROW LEVEL SECURITY", "Orders RLS or browser role safety mismatch"],
  ["browser role bypass", "ALTER ROLE authenticated BYPASSRLS", "Orders RLS or browser role safety mismatch"],
  ["browser schema CREATE", "GRANT CREATE ON SCHEMA public TO authenticated", "Orders RLS or browser role safety mismatch"],
  ["column type", "ALTER TABLE order_tracking_shipments ALTER COLUMN revision TYPE bigint", "Column type/nullability mismatch"],
  ["column nullability", "ALTER TABLE order_tracking_shipments ALTER COLUMN revision DROP NOT NULL", "Column type/nullability mismatch"],
  ["function search_path", "ALTER FUNCTION order_tracking_initialize(uuid,boolean) SET search_path=public", "Function definition/configuration mismatch"],
  ["disabled trigger", "ALTER TABLE orders DISABLE TRIGGER order_tracking_guard", "Tracking trigger mismatch"],
  ["permissive privacy policy", "DROP POLICY order_tracking_private_projection ON orders; CREATE POLICY order_tracking_private_projection ON orders FOR SELECT TO authenticated USING(true)", "privacy policy mismatch"],
  ["extra column", "ALTER TABLE order_tracking_shipments ADD COLUMN unexpected text", "Column inventory mismatch"],
  ["constraint removal", "ALTER TABLE order_tracking_shipments DROP CONSTRAINT order_tracking_shipments_state_check", "catalog drift"],
  ["ledger access", "GRANT USAGE ON SCHEMA order_tracking_deploy TO anon", "Private deployment metadata exposed"],
]) test(`postflight detects ${name} tampering and rollback refuses drift`, async () => {
  await db.exec(authorize(install));
  await db.exec(mutation);
  await reject(verify, message);
  await reject(authorize(rollback, "REMOVE_UNUSED_ORDER_TRACKING"), message);
  await originalUnchanged();
});
test("verification pins its search path instead of depending on operator session defaults", async () => {
  await db.exec("SET search_path=pg_catalog");
  await db.exec(authorize(install));
  await db.exec(verify);
  await db.exec("RESET search_path");
});
test("postflight failure aborts the entire installation", async () => {
  const tampered = authorize(install).replace("-- END CANONICAL MIGRATION BODY.",
    "-- END CANONICAL MIGRATION BODY.\nALTER TABLE order_tracking_shipments ADD COLUMN unexpected text;");
  await reject(tampered, "Column inventory mismatch");
  await uninstalled();
  await originalUnchanged();
});
test("empty rollback removes only tracking objects and preserves old orders and their policy", async () => {
  await db.exec(authorize(install));
  await db.exec(authorize(rollback, "REMOVE_UNUSED_ORDER_TRACKING"));
  await uninstalled();
  await originalUnchanged();
  expect((await db.query("SELECT polname FROM pg_policy WHERE polrelid='orders'::regclass")).rows)
    .toEqual([{ polname: "fixture_read" }]);
  await db.exec(authorize(install));
  await db.exec(verify);
});
test("rollback refuses if any order was enrolled, even without events/jobs", async () => {
  await db.exec(authorize(install));
  await db.exec(`INSERT INTO order_tracking_orders(order_id,is_test) VALUES('${originalId}',true)`);
  await reject(authorize(rollback, "REMOVE_UNUSED_ORDER_TRACKING"), "Tracking history exists");
  await db.exec(verify);
  expect((await db.query("SELECT count(*)::int AS count FROM order_tracking_orders")).rows[0]).toEqual({ count: 1 });
  await originalUnchanged();
});
test("unrelated dependency blocks rollback atomically without CASCADE", async () => {
  await db.exec(authorize(install));
  await db.exec("CREATE VIEW unrelated_tracking_dependency AS SELECT id FROM order_tracking_shipments");
  await reject(authorize(rollback, "REMOVE_UNUSED_ORDER_TRACKING"), /depend/);
  await db.exec(verify);
  expect((await db.query("SELECT to_regclass('unrelated_tracking_dependency') IS NOT NULL AS present")).rows[0])
    .toEqual({ present: true });
});
