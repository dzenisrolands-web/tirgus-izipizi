import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ids = {
  alice: "10000000-0000-4000-8000-000000000011",
  bob: "10000000-0000-4000-8000-000000000012",
  admin: "10000000-0000-4000-8000-000000000013",
  carol: "10000000-0000-4000-8000-000000000014",
};
export function franchiseFixtureSession(name) {
  const user = {
    id: ids[name], email: `${name}@example.invalid`, email_confirmed_at: "2020-01-01T00:00:00Z",
    aud: "authenticated", role: "authenticated", created_at: "2020-01-01T00:00:00Z",
    app_metadata: { is_super_admin: name === "admin" }, user_metadata: {},
  };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  // Invalid syntactic fixture only: never an authenticated production session.
  const token = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url") + "."
    + Buffer.from(JSON.stringify({ sub: user.id, role: "authenticated", exp: expires, iss: "https://example.invalid/auth/v1" })).toString("base64url")
    + ".aW52YWxpZA";
  return { user, access_token: token, refresh_token: "invalid-fixture", expires_in: 3600, expires_at: expires, token_type: "bearer" };
}
function fixtureUser(token) {
  if (!token?.endsWith(".aW52YWxpZA")) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    const name = Object.keys(ids).find(name => ids[name] === payload.sub);
    return name && payload.iss === "https://example.invalid/auth/v1" ? franchiseFixtureSession(name).user : null;
  } catch { return null; }
}
let database;
let queue = Promise.resolve();
async function getDatabase() {
  if (!database) database = (async () => {
    const db = new PGlite();
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;
      INSERT INTO auth.users VALUES('${ids.alice}'),('${ids.bob}'),('${ids.admin}'),('${ids.carol}');`);
    await db.exec(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations/202612220001_franchise_entry.sql"), "utf8"));
    await db.exec(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations/202612260001_franchise_source.sql"), "utf8"));
    return db;
  })();
  return database;
}
async function rpc(name, args) {
  const operations = {
    marketplace_partner_ready: ["SELECT public.marketplace_partner_ready() AS value", []],
    marketplace_partner_state: ["SELECT public.marketplace_partner_state($1::uuid) AS value", [args.p_user_id]],
    marketplace_partner_submit: ["SELECT public.marketplace_partner_submit($1::uuid,$2::text,$3::jsonb,$4::uuid,$5::integer) AS value",
      [args.p_user_id,args.p_email,JSON.stringify(args.p_payload),args.p_request_id,args.p_expected_revision]],
    marketplace_partner_review: ["SELECT public.marketplace_partner_review($1::uuid,$2::uuid,$3::text,$4::integer,$5::text,$6::uuid) AS value",
      [args.p_actor_id,args.p_application_id,args.p_action,args.p_expected_revision,args.p_reason,args.p_request_id]],
    marketplace_partner_list: ["SELECT public.marketplace_partner_list($1::timestamptz,$2::uuid) AS value", [args.p_before ?? null,args.p_before_id ?? null]],
  };
  if (!operations[name]) throw new Error("Unexpected synthetic RPC");
  const run = queue.then(async () => {
    const db = await getDatabase();
    await db.exec("BEGIN; SET LOCAL ROLE service_role;");
    try {
      const result = await db.query(operations[name][0], operations[name][1]);
      await db.exec("COMMIT");
      return result.rows[0].value;
    } catch (error) { await db.exec("ROLLBACK"); throw error; }
  });
  queue = run.catch(() => {});
  return run;
}
export async function franchiseFixtureResponse(input, init = {}, options = {}) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== "https://example.invalid") throw new Error("Synthetic franchise backend forbids real services.");
  const method = init.method ?? (input instanceof Request ? input.method : "GET");
  const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "content-range": "*/0" };
  const json = (data, status = 200) => Response.json(data, { status, headers });
  if (method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (url.pathname === "/auth/v1/user") {
    const user = fixtureUser(new Headers(init.headers).get("authorization")?.replace(/^Bearer /i, ""));
    return user ? json(user) : json({ message: "Invalid fixture session" }, 401);
  }
  if (url.pathname === "/auth/v1/signup") {
    if (!options.browserAuth) throw new Error("Server-side signup forbidden in fixture.");
    const session = franchiseFixtureSession(options.user ?? "alice");
    return json(options.signupSession ? session : { user: { ...session.user, email_confirmed_at: null }, session: null });
  }
  if (url.pathname === "/auth/v1/token") {
    if (!options.browserAuth) throw new Error("External sign-in forbidden in server fixture.");
    return json(franchiseFixtureSession(options.user ?? "alice"));
  }
  if (url.pathname === "/auth/v1/recover") {
    if (!options.browserAuth) throw new Error("Real recovery emails forbidden.");
    return json({});
  }
  if (url.pathname.startsWith("/rest/v1/rpc/marketplace_partner_")) {
    try { return json(await rpc(url.pathname.split("/").at(-1), JSON.parse(String(init.body ?? "{}")))); }
    catch (error) { return json({ code: error.code ?? "XX000", message: "Synthetic operation refused" }, 400); }
  }
  if (!["GET", "HEAD"].includes(method)) throw new Error("Unexpected write in synthetic franchise fixture.");
  if (url.pathname === "/rest/v1/profiles") {
    const id = (url.searchParams.get("id") ?? "").replace(/^eq\./, "");
    return json({ id, role: "buyer" });
  }
  return json([]);
}
if (process.env.IZIPIZI_FRANCHISE_UI_FIXTURE === "1") {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://example.invalid") throw new Error("Fixture requires dummy configuration.");
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === "https://example.invalid") return franchiseFixtureResponse(input, init);
    if (["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) return original(input, init);
    throw new Error("Franchise UI preload refuses non-loopback services.");
  };
}
