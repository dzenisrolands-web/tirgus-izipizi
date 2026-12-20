import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const action = process.argv[2] ?? "check";
const help = `Local-only PostgreSQL 17.6 migration rehearsal
  node local.mjs check
  node local.mjs start
  node local.mjs restore <schema-only-public-and-auth.sql>
  node local.mjs preflight
  node local.mjs stop

Requires Docker with Compose. No cloud resources or production DB writes.
The database has no published ports and no network. Access is docker exec only.
start creates an EMPTY baseline; it is NOT a production-schema clone.
restore imports a schema-only export into an empty baseline in one transaction.
Take the export outside this repository, using a schema-only Supabase CLI dump
of public,auth (no --data-only). Treat schema exports as private.
The dump must come from an independently confirmed source project; compare its
catalog with production before claiming clone fidelity. Supabase-managed roles,
extensions or other dependencies may require explicit local compatibility work.
Restore failures stop the operation; they never count as a successful rehearsal.
preflight tests prerequisites only; it DOES NOT install the tracking migration.
stop preserves the local volume. Never point an application at production for
this rehearsal. No emails, SMS, payments or production tokens belong here.
`;
if (action === "--help" || action === "help") {
  console.log(help);
} else {
  if (!["check", "start", "restore", "preflight", "stop"].includes(action)) {
    throw new Error("Unknown action. Use --help.");
  }
  // A generated local-only secret is placed in the child environment, never args/logs.
  const env = { ...process.env };
  env.TRACKING_REHEARSAL_PASSWORD ??= randomBytes(32).toString("base64url");
  const context = spawnSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], {
    encoding: "utf8", windowsHide: true, env, timeout: 15_000,
  });
  const endpoint = env.DOCKER_HOST || context.stdout?.trim() || "";
  const localEndpoint = endpoint.startsWith("npipe://") || endpoint.startsWith("unix://");
  const probe = localEndpoint
    ? spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      encoding: "utf8", windowsHide: true, env, timeout: 15_000,
    }) : null;
  const composeProbe = probe?.status === 0
    ? spawnSync("docker", ["compose", "version", "--short"], { encoding: "utf8", windowsHide: true, env, timeout: 15_000 })
    : null;
  const available = localEndpoint && probe?.status === 0 && composeProbe?.status === 0;
  if (action === "check") {
    console.log(JSON.stringify({ dockerAvailable: probe?.status === 0, localDockerEndpoint: localEndpoint,
      composeAvailable: composeProbe?.status === 0, canStart: available,
      sourceSchemaImported: "not_checked", migrationExecuted: false }, null, 2));
    if (!available) process.exitCode = 2;
  } else {
    if (!available) throw new Error("Docker with Compose is unavailable. No database was created. Use --help.");
    const compose = (...args) => ["compose", "--project-name", "izipizi-order-tracking-rehearsal",
      "--file", resolve(here, "compose.yaml"), ...args];
    function run(args, input) {
      const result = spawnSync("docker", args, { encoding: "utf8", windowsHide: true, env,
        input, maxBuffer: 16 * 1024 * 1024, timeout: 180_000 });
      if (result.status !== 0) {
        // DDL errors can contain sensitive source definitions; do not echo them.
        throw new Error("Local Docker/SQL step failed. Source SQL and tool output withheld. No production operation was attempted.");
      }
      return result.stdout;
    }
    const psql = (sql, atomic = false) => run(compose("exec", "-T", "db", "psql",
      "--no-psqlrc", "--username=postgres", "--dbname=tracking_rehearsal",
      "--set=ON_ERROR_STOP=1", "--quiet", "--tuples-only", "--no-align",
      ...(atomic ? ["--single-transaction"] : [])), sql);
    function assertLocalBaseline() {
      const marker = psql(`SELECT current_database()='tracking_rehearsal'
        AND environment='local-only' FROM tracking_rehearsal_meta.baseline WHERE id;\n`).trim();
      if (marker !== "t") throw new Error("Expected isolated local baseline marker not found.");
    }
    if (action === "start") {
      run(compose("up", "--detach", "--wait"));
      assertLocalBaseline();
      console.log("Empty isolated PostgreSQL started. Import and compare the real schema before rehearsal.");
    } else if (action === "stop") {
      assertLocalBaseline();
      run(compose("down"));
      console.log("Local rehearsal stopped; volume preserved.");
    } else {
      assertLocalBaseline();
      if (action === "restore") {
        if (!process.argv[3]) throw new Error("A private schema-only export path is required.");
        const empty = psql(`SELECT NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname IN ('public','auth') AND c.relkind IN ('r','p'));\n`).trim();
        if (empty !== "t") throw new Error("Refusing to overwrite existing public/auth tables.");
        const schema = readFileSync(resolve(process.argv[3]), "utf8");
        if (/^(?:COPY\s+.+\s+FROM\s+stdin|INSERT\s+INTO\s+)/im.test(schema)) {
          throw new Error("Data-bearing or ambiguous SQL refused; provide a schema-only export.");
        }
        const hash = createHash("sha256").update(schema).digest("hex");
        // Schema files are operator inputs, never downloaded/executed automatically.
        // They run only in a networkless, local disposable container.
        psql(schema + `\nUPDATE tracking_rehearsal_meta.baseline SET schema_sha256='${hash}',
          schema_imported_at=now() WHERE id;\n`, true);
        console.log(JSON.stringify({ schemaImported: true, schemaSha256: hash,
          cloneFidelity: "requires_catalog_comparison", migrationExecuted: false }, null, 2));
      } else {
        const imported = psql("SELECT schema_imported_at IS NOT NULL FROM tracking_rehearsal_meta.baseline WHERE id;\n").trim();
        if (imported !== "t") throw new Error("No production-schema export imported; an empty baseline is not a clone.");
        const sql = readFileSync(resolve(here, "../preflight.sql"), "utf8");
        // Generated preflight contains catalog metadata only.
        const result = psql(sql).trim();
        if (!result.startsWith("t|")) throw new Error("Local schema prerequisites failed; migration must not run.");
        console.log(result);
      }
    }
  }
}
