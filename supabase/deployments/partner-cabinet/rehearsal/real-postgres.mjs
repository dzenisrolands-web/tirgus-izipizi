/**
 * Explicitly invoked synthetic rehearsal. Never imported by the application.
 * Requires parent-provisioned Windows tooling and environment-only test secret.
 * No downloads, npm installs, services, plaintext password files, or deletion.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, createConnection } from "node:net";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { access, copyFile, mkdir, mkdtemp, open, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ids = {
  alice: "10000000-0000-4000-8000-000000000011",
  bob: "10000000-0000-4000-8000-000000000012",
  admin: "10000000-0000-4000-8000-000000000013",
  unconfirmed: "10000000-0000-4000-8000-000000000014",
  spoof: "10000000-0000-4000-8000-000000000015",
};
const reason = "Synthetic isolated real PostgreSQL rehearsal";
const migrations = ["202612220001_franchise_entry.sql", "202612260001_franchise_source.sql", "202612260002_partner_cabinet.sql"];
const result = {
  production: false, synthetic: true, executed: true, ok: false,
  startedAt: new Date().toISOString(), stage: "preflight",
  postgres: null, races: [], backupRestore: {}, gracefulStopped: false,
  limitations: ["Synthetic auth/storage baseline is not a full Supabase installation or production activation approval."],
};
const clients = new Set();
let runDir;
let binaries;
let port;
let Client;
let startAttempted = false;
let started = false;
const user = "cabinet_rehearsal";
const delay = milliseconds => new Promise(resolveDelay => setTimeout(resolveDelay, milliseconds));
const quote = name => {
  assert.match(name, /^[a-z_][a-z0-9_]*$/);
  return `"${name}"`;
};
const disposableName = name => {
  assert.match(name, /^cabinet_test_[a-z0-9_]+$/);
  return name;
};
const inside = (root, path) => {
  const child = relative(resolve(root), resolve(path));
  assert.ok(child && child !== ".." && !child.startsWith(`..${sep}`) && !isAbsolute(child), "Expected a strict child of the isolated Temp root");
};
const environment = (withDatabasePassword = false) => {
  // Do not inherit ambient DB URLs, connection overrides, production credentials,
  // or the source test-secret variable into native processes.
  const env = {};
  for (const key of ["SystemRoot", "WINDIR", "COMSPEC", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SystemDrive", "PATH", "PATHEXT", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "LANG", "LC_ALL"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (withDatabasePassword) env.PGPASSWORD = process.env.PG_CABINET_TEST_PASSWORD;
  return env;
};
async function native(executable, args, label, withDatabasePassword = false, timeout = 45000) {
  const logPath = join(runDir, `${label}.log`);
  const output = await open(logPath, "wx");
  try {
    await new Promise((resolveChild, reject) => {
      const child = spawn(executable, args, { windowsHide: true, shell: false, env: environment(withDatabasePassword), stdio: ["ignore", output.fd, output.fd] });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeout);
      child.once("error", () => { clearTimeout(timer); reject(new Error(`${label}: native process could not start`)); });
      child.once("close", code => {
        clearTimeout(timer);
        if (timedOut || code !== 0) reject(new Error(`${label}: ${timedOut ? "timed out" : `exit ${code}`}; inspect retained native log`));
        else resolveChild();
      });
    });
  } finally {
    await output.close();
  }
}
async function freePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolveListen); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return address.port;
}
async function initialiseWithPipe(dataDir) {
  const pipeName = `\\\\.\\pipe\\izipizi-cabinet-${randomUUID()}`;
  let delivered = false;
  let pipeFailure;
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => { pipeFailure = true; });
    if (delivered) { socket.destroy(); return; }
    delivered = true;
    // Only runtime code accesses the secret. Never format it in a log, argument,
    // result, config object, SQL value, source fixture, or disk password file.
    socket.end(process.env.PG_CABINET_TEST_PASSWORD + "\n");
  });
  server.on("error", () => { pipeFailure = true; });
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(pipeName, resolveListen);
  });
  try {
    await native(binaries.initdb, [
      "-D", dataDir, "-U", user, "--auth=scram-sha-256", `--pwfile=${pipeName}`,
      "--encoding=UTF8", "--locale=C", "--no-instructions",
    ], "initdb-named-pipe");
    assert.ok(delivered && !pipeFailure, "Named-pipe password delivery was not confirmed; no disk-password fallback is permitted");
    result.passwordDelivery = "single-connection Windows named pipe; no plaintext disk file";
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolveClose => server.close(() => resolveClose()));
  }
}
async function connect(database = "postgres") {
  assert.ok(database === "postgres" || /^cabinet_test_[a-z0-9_]+$/.test(database));
  const client = new Client({
    user, password: process.env.PG_CABINET_TEST_PASSWORD, host: "127.0.0.1", port, database,
    application_name: "izipizi_synthetic_cabinet_rehearsal", connectionTimeoutMillis: 10000, ssl: false,
    query_timeout: 25000,
  });
  client.on("error", () => { result.unexpectedConnectionError = true; });
  await client.connect();
  clients.add(client);
  const state = (await client.query("SELECT current_database() AS db,inet_server_addr()::text AS address,pg_backend_pid() AS pid")).rows[0];
  assert.equal(state.db, database);
  assert.equal(state.address, "127.0.0.1");
  await client.query("SET timezone='UTC'");
  return client;
}
async function close(client) {
  if (!client || !clients.has(client)) return;
  clients.delete(client);
  await client.end();
}
async function asRole(client, identity, operation) {
  const role = ["anon", "service_role", "cabinet_public_probe"].includes(identity) ? identity : "authenticated";
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('statement_timeout','20000',true)");
    await client.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role, ...(ids[identity] ? { sub: ids[identity] } : {}) })]);
    await client.query(`SET LOCAL ROLE ${quote(role)}`);
    const value = await operation();
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
async function rpc(client, identity, name, args = []) {
  const signatures = {
    fr_cabinet_ready: [], fr_catalog: [], fr_cabinet_snapshot: ["text", "jsonb"],
    fr_cabinet_command: ["text", "jsonb", "uuid", "integer"],
    marketplace_partner_submit: ["uuid", "text", "jsonb", "uuid", "integer"],
    marketplace_partner_review: ["uuid", "uuid", "text", "integer", "text", "uuid"],
  };
  const casts = signatures[name];
  assert.ok(casts && casts.length === args.length);
  return asRole(client, identity, async () => (await client.query(
    `SELECT public.${quote(name)}(${casts.map((cast, index) => `$${index + 1}::${cast}`).join(",")}) AS value`,
    args.map((value, index) => casts[index] === "jsonb" ? JSON.stringify(value) : value),
  )).rows[0].value);
}
const command = (client, identity, action, payload, revision = 0, requestId = randomUUID()) =>
  rpc(client, identity, "fr_cabinet_command", [action, payload, requestId, revision]);
const snapshot = (client, identity = "admin") => rpc(client, identity, "fr_cabinet_snapshot", [identity === "admin" ? "admin" : "partner", {}]);
async function canonical(client, nativeOnly = false) {
  const schemaPredicate = nativeOnly
    ? "schemaname='public' AND tablename LIKE 'marketplace_partner_%'"
    : "(schemaname='public' AND (tablename LIKE 'fr\\_%' ESCAPE '\\' OR tablename LIKE 'marketplace_partner_%')) OR schemaname IN ('auth','storage')";
  const tables = (await client.query(`SELECT schemaname,tablename FROM pg_tables WHERE ${schemaPredicate} ORDER BY schemaname,tablename`)).rows;
  const data = {};
  for (const table of tables) {
    const name = `${quote(table.schemaname)}.${quote(table.tablename)}`;
    // Keep numeric values inside server-produced JSON TEXT: JSON.parse would
    // silently lose cents above Number.MAX_SAFE_INTEGER.
    data[`${table.schemaname}.${table.tablename}`] = (await client.query(
      `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb)::text AS canonical FROM ${name} t`,
    )).rows[0].canonical;
  }
  if (nativeOnly) return { data };
  const acl = (await client.query(`
    SELECT jsonb_build_object(
      'schemas',coalesce((SELECT jsonb_agg(x ORDER BY x.name) FROM (
        SELECT nspname name,pg_get_userbyid(nspowner) owner,nspacl::text acl
        FROM pg_namespace WHERE nspname IN ('public','auth','storage')
      ) x),'[]'::jsonb),
      'relations',coalesce((SELECT jsonb_agg(x ORDER BY x.schema,x.name) FROM (
        SELECT n.nspname schema,c.relname name,c.relkind,c.relrowsecurity,c.relforcerowsecurity,
          pg_get_userbyid(c.relowner) owner,c.relacl::text acl
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN ('public','auth','storage') AND c.relkind IN ('r','S','v','m')
      ) x),'[]'::jsonb),
      'functions',coalesce((SELECT jsonb_agg(x ORDER BY x.schema,x.name,x.arguments) FROM (
        SELECT n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) arguments,
          pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,p.proacl::text acl,pg_get_functiondef(p.oid) definition
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','auth','storage')
      ) x),'[]'::jsonb),
      'defaults',coalesce((SELECT jsonb_agg(x ORDER BY x.schema,x.owner,x.kind) FROM (
        SELECT n.nspname schema,pg_get_userbyid(d.defaclrole) owner,d.defaclobjtype kind,d.defaclacl::text acl
        FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
      ) x),'[]'::jsonb),
      'policies',coalesce((SELECT jsonb_agg(x ORDER BY x.schemaname,x.tablename,x.policyname) FROM (
        SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
        WHERE schemaname IN ('public','auth','storage')
      ) x),'[]'::jsonb)
    )::text AS canonical
  `)).rows[0].canonical;
  const sequences = {};
  for (const sequence of (await client.query("SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname IN ('public','auth','storage') ORDER BY schemaname,sequencename")).rows) {
    sequences[`${sequence.schemaname}.${sequence.sequencename}`] = (await client.query(
      `SELECT last_value::text AS value,is_called FROM ${quote(sequence.schemaname)}.${quote(sequence.sequencename)}`,
    )).rows[0];
  }
  return { data, acl, sequences };
}
async function backup(database, fileName) {
  const path = join(runDir, fileName);
  await native(binaries.pg_dump, ["-h", "127.0.0.1", "-p", String(port), "-U", user, "-d", disposableName(database), "-Fc", "--no-owner", "-f", path], `dump-${fileName}`, true);
  const size = (await stat(path)).size;
  assert.ok(size > 0);
  return { path, bytes: size, format: "PostgreSQL custom" };
}
async function restore(control, name, dump, label) {
  disposableName(name);
  await control.query(`CREATE DATABASE ${quote(name)} TEMPLATE template0`);
  await native(binaries.pg_restore, ["-h", "127.0.0.1", "-p", String(port), "-U", user, "-d", name, "--no-owner", "--exit-on-error", dump.path], label, true);
  return connect(name);
}
function syntheticIban(account) {
  const bban = `HABA${account.padStart(13, "0")}`;
  const digits = `${bban}LV00`.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
  return `LV${(BigInt(98) - BigInt(digits) % BigInt(97)).toString().padStart(2, "0")}${bban}`;
}
const profilePayload = (identity, bank = false) => ({
  fullName: `Synthetic ${identity}`, phone: "+37120000000", city: "Test City", partnerType: "person",
  companyName: "", companyRegNo: "", address: "Synthetic street 1",
  vatPayer: bank, vatNo: bank ? "LV40000000000" : "", iban: bank ? syntheticIban("1") : "",
  consent: true, source: "tirgus",
});
const lockerPayload = (name, shareTotalBps = 100) => ({
  name, city: "Test City", address: "Synthetic street 2", description: "", externalId: "",
  status: "operating", active: true, forSale: true, openingBalanceVerified: true,
  shareTotalBps, pricePerPercentCents: "10001", minShareBps: 1, compartments: 100,
  palletPlaces: 5, palletPriceCents: "1250", extras: [], reason,
});
async function makeLocker(client, name, shareTotalBps = 100) {
  result.stage = "setup:locker";
  const receipt = await command(client, "admin", "locker.save", lockerPayload(name, shareTotalBps));
  assert.ok(receipt.entityId);
  return receipt.entityId;
}
async function race(database, label, drafts, fulfilledExpected, verify) {
  result.stage = `race:${label}`;
  const first = await connect(database);
  const second = await connect(database);
  const barrier = await connect(database);
  const monitor = await connect(database);
  let pending;
  let barrierOpen = false;
  try {
    const pids = await Promise.all([first, second, barrier, monitor].map(async client => (await client.query("SELECT pg_backend_pid() pid")).rows[0].pid));
    assert.equal(new Set(pids).size, 4, "A real race requires distinct PostgreSQL backend processes");
    await barrier.query("BEGIN");
    barrierOpen = true;
    await barrier.query("SELECT pg_advisory_xact_lock(hashtextextended('fr-ledger-command-v1',0))");
    const run = (client, draft) => command(client, draft.identity, draft.action, draft.payload, draft.revision, draft.requestId);
    pending = Promise.allSettled([run(first, drafts[0]), run(second, drafts[1])]);
    const deadline = Date.now() + 10000;
    let waiting = [];
    while (Date.now() < deadline) {
      waiting = (await monitor.query(
        "SELECT pid FROM pg_stat_activity WHERE pid=ANY($1::int[]) AND state='active' AND wait_event_type='Lock' AND wait_event='advisory' ORDER BY pid",
        [[pids[0], pids[1]]],
      )).rows.map(row => row.pid);
      if (waiting.length === 2) break;
      await delay(25);
    }
    assert.equal(waiting.length, 2, "Both command backends must be observed waiting behind the explicit barrier");
    await barrier.query("COMMIT");
    barrierOpen = false;
    const settled = await pending;
    assert.equal(settled.filter(item => item.status === "fulfilled").length, fulfilledExpected);
    const invariant = await verify(monitor, settled);
    result.races.push({
      label, backendPids: pids.slice(0, 2), barrierPid: pids[2], monitorPid: pids[3],
      observedWaitingBackendPids: waiting, overlapProven: true,
      fulfilled: settled.filter(item => item.status === "fulfilled").length,
      replayedReceipts: settled.filter(item => item.status === "fulfilled" && item.value.replayed).length,
      rejectedCodes: settled.filter(item => item.status === "rejected").map(item => String(item.reason?.code || "unspecified")),
      invariant,
    });
  } finally {
    if (barrierOpen) await barrier.query("ROLLBACK").catch(() => undefined);
    if (pending) await pending;
    await Promise.allSettled([first, second, barrier, monitor].map(close));
  }
}
const draft = (identity, action, payload, revision = 0, requestId = randomUUID()) => ({ identity, action, payload, revision, requestId });
async function capacityInvariant(client, lockerId) {
  const row = (await client.query(
    "SELECT share_total_bps total,public.fr_capacity_used(id) used,(SELECT count(*)::int FROM public.fr_reservations WHERE locker_id=$1) reservations,(SELECT count(*)::int FROM public.fr_shares WHERE locker_id=$1) shares FROM public.fr_lockers WHERE id=$1::uuid", [lockerId],
  )).rows[0];
  assert.equal(row.total, 100);
  assert.equal(row.used, 70);
  assert.equal(row.reservations + row.shares, 1);
  return { capacityNotExceeded: true, oneAllocation: true };
}
async function paymentInvariant(client, reservationId, requestId, expectedCents, shares) {
  const row = (await client.query(`
    SELECT received_cents::text received,
      (SELECT count(*)::int FROM public.fr_payments WHERE request_id=$2::uuid) payments,
      (SELECT count(*)::int FROM public.fr_receipts WHERE request_id=$2::uuid) receipts,
      (SELECT count(*)::int FROM public.fr_shares WHERE reservation_id=r.id) shares,
      (SELECT count(*)::int FROM public.fr_audit WHERE detail->>'requestId'=$2::text) audits
    FROM public.fr_reservations r WHERE id=$1::uuid
  `, [reservationId, requestId])).rows[0];
  assert.equal(row.received, expectedCents);
  assert.equal(row.payments, 1);
  assert.equal(row.receipts, 1);
  assert.equal(row.shares, shares);
  assert.equal(row.audits, 1);
  return { exactReceivedCents: true, onePayment: true, oneReceipt: true, allocatedShares: shares, oneAudit: true };
}

async function main() {
  assert.equal(process.platform, "win32", "This reviewed runner is specifically for Windows named-pipe password delivery");
  assert.equal(process.arch, "x64");
  assert.ok(process.env.CABINET_PG_TOOL_ROOT && process.env.CABINET_REPO_ROOT, "Parent must supply the isolated tooling and repository roots");
  assert.ok(process.env.PG_CABINET_TEST_PASSWORD, "Parent must supply an environment-only disposable test password");
  const toolRoot = resolve(process.env.CABINET_PG_TOOL_ROOT);
  const repositoryRoot = resolve(process.env.CABINET_REPO_ROOT);
  inside(tmpdir(), toolRoot);
  assert.notEqual(repositoryRoot, toolRoot);
  runDir = await mkdtemp(join(toolRoot, "run-"));
  result.evidenceRoot = runDir;
  await mkdir(join(runDir, "source"));
  const require = createRequire(join(toolRoot, "tooling", "package.json"));
  ({ Client } = require("pg"));
  const packageFile = require.resolve("@embedded-postgres/windows-x64");
  const packageMetadata = JSON.parse(await readFile(join(dirname(packageFile), "..", "package.json"), "utf8"));
  assert.equal(packageMetadata.name, "@embedded-postgres/windows-x64");
  assert.equal(packageMetadata.version, "17.12.0-beta.19", "Re-review the tooling pin before changing the local binary version");
  result.tooling = { package: packageMetadata.name, version: packageMetadata.version };
  const nativePackage = await import(pathToFileURL(packageFile).href);
  const binDir = dirname(nativePackage.postgres);
  binaries = { ...nativePackage, pg_dump: join(binDir, "pg_dump.exe"), pg_restore: join(binDir, "pg_restore.exe") };
  for (const file of [binaries.initdb, binaries.postgres, binaries.pg_ctl, binaries.pg_dump, binaries.pg_restore]) {
    inside(toolRoot, file);
    await access(file);
  }
  // Freeze the actively edited source files once, so both dump/restore stages
  // and the evidence refer to exactly the same reviewed input bytes.
  for (const name of migrations) await copyFile(join(repositoryRoot, "supabase", "migrations", name), join(runDir, "source", name));
  await copyFile(join(here, "baseline.sql"), join(runDir, "source", "baseline.sql"));
  result.migrationSources = migrations.map(name => join(runDir, "source", name));
  const dataDir = join(runDir, "data");
  result.stage = "initdb-named-pipe";
  await initialiseWithPipe(dataDir);
  port = await freePort();
  result.stage = "start";
  startAttempted = true;
  await native(binaries.pg_ctl, [
    "-D", dataDir, "-l", join(runDir, "postgres.log"), "-o",
    `-h 127.0.0.1 -p ${port} -c max_connections=20 -c timezone=UTC -c log_statement=none -c log_error_verbosity=terse -c log_min_error_statement=panic -c log_parameter_max_length=0 -c log_parameter_max_length_on_error=0`, "-w", "-t", "30", "start",
  ], "pg-ctl-start");
  started = true;
  const control = await connect();
  result.postgres = (await control.query("SELECT version() version,current_setting('server_version_num') version_number,inet_server_addr()::text address")).rows[0];
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const baselineName = `cabinet_test_baseline_${suffix}`;
  const workingName = `cabinet_test_work_${suffix}`;
  const restoredName = `cabinet_test_restore_${suffix}`;
  result.databases = [baselineName, workingName, restoredName];
  await control.query(`CREATE DATABASE ${quote(baselineName)} TEMPLATE template0`);
  const baseline = await connect(baselineName);
  result.stage = "synthetic-baseline";
  await baseline.query(await readFile(join(runDir, "source", "baseline.sql"), "utf8"));
  for (const [name, id] of Object.entries(ids)) await baseline.query(
    "INSERT INTO auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)",
    [id, `${name}@cabinet.invalid`, name === "unconfirmed" ? null : "2020-01-01T00:00:00Z",
      JSON.stringify(name === "admin" ? { is_super_admin: true } : {}), JSON.stringify({ is_super_admin: true, role: "admin", email_confirmed: true })],
  );
  for (const name of migrations.slice(0, 2)) await baseline.query(await readFile(join(runDir, "source", name), "utf8"));
  await rpc(baseline, "service_role", "marketplace_partner_submit", [
    ids.alice, "alice@cabinet.invalid", { contactName: "Synthetic alice", phone: "+37120000000", city: "Test City", interest: "existing-point", company: "", message: "Synthetic preserved source", consentVersion: "franchise-contact-v1", source: "tirgus" }, randomUUID(), 0,
  ]);
  const application = (await baseline.query("SELECT id,revision FROM public.marketplace_partner_applications WHERE user_id=$1", [ids.alice])).rows[0];
  await rpc(baseline, "service_role", "marketplace_partner_review", [ids.admin, application.id, "approve", application.revision, reason, randomUUID()]);
  const preservedBaseline = (await baseline.query(`
    SELECT a.status application_status,a.source,m.status membership_status,
      (SELECT count(*)::int FROM public.marketplace_partner_audit WHERE application_id=a.id) audits
    FROM public.marketplace_partner_applications a
    JOIN public.marketplace_partner_memberships m ON m.application_id=a.id
    WHERE a.user_id=$1
  `, [ids.alice])).rows[0];
  assert.deepEqual(preservedBaseline, { application_status: "approved", source: "tirgus", membership_status: "active", audits: 2 });
  const sourceBefore = await canonical(baseline, true);
  const baselineBefore = await canonical(baseline);
  const baselineDump = await backup(baselineName, "baseline.dump");
  result.stage = "baseline-restore";
  const work = await restore(control, workingName, baselineDump, "restore-baseline");
  assert.deepEqual(await canonical(work), baselineBefore);
  result.backupRestore.baseline = { ...baselineDump, restoredDatabase: workingName, exactDataAclAndSequences: true, realV2ApplicationMembershipAndAudit: true };
  await close(baseline);
  result.stage = "apply-cabinet-draft";
  await work.query(await readFile(join(runDir, "source", migrations[2]), "utf8"));
  assert.deepEqual(await canonical(work, true), sourceBefore);
  const off = (await work.query("SELECT enabled,catalog_enabled FROM public.fr_settings")).rows[0];
  assert.deepEqual(off, { enabled: false, catalog_enabled: false });
  assert.equal((await rpc(work, "anon", "fr_cabinet_ready")).ready, false);
  assert.deepEqual(await rpc(work, "anon", "fr_catalog"), []);
  const rawAccess = (await work.query(`
    SELECT count(*)::int count FROM pg_tables t
    CROSS JOIN (VALUES('anon'),('authenticated'),('service_role'),('cabinet_public_probe')) r(role_name)
    WHERE t.schemaname='public' AND t.tablename LIKE 'fr\\_%' ESCAPE '\\'
      AND (has_table_privilege(r.role_name,format('%I.%I',t.schemaname,t.tablename),
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r.role_name,format('%I.%I',t.schemaname,t.tablename),'SELECT,INSERT,UPDATE,REFERENCES'))
  `)).rows[0].count;
  assert.equal(rawAccess, 0, "Native tables must deny browser, PUBLIC-only probe, and service-role access despite inherited default ACLs");
  const leakedHelpers = (await work.query(`
    SELECT count(*)::int count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN (VALUES('anon'),('authenticated'),('service_role'),('cabinet_public_probe')) r(role_name)
    WHERE n.nspname='public' AND p.proname LIKE 'fr\\_%' ESCAPE '\\'
      AND has_function_privilege(r.role_name,p.oid,'EXECUTE')
      AND NOT (
        r.role_name IN ('anon','authenticated') AND p.proname IN ('fr_cabinet_ready','fr_catalog','fr_is_admin')
        OR r.role_name='authenticated' AND p.proname IN ('fr_cabinet_snapshot','fr_cabinet_command','fr_cabinet_export')
      )
  `)).rows[0].count;
  assert.equal(leakedHelpers, 0, "Only the explicit public RPC allowlist may be executable");
  result.defaultAclIsolation = { rawTablesDenied: true, privateHelpersDenied: true };
  result.defaultsOff = true;
  result.nativeSourcePreservedByMigration = true;
  result.stage = "setup:enable-cabinet";
  const settings = (await snapshot(work)).settings;
  await command(work, "admin", "settings.save", { enabled: true, catalogEnabled: true, holdDays: 7, vatBps: 2100, requireApproval: false, pendingMaxActive: 3, reason }, settings.revision);
  const partners = {};
  for (const identity of ["alice", "bob"]) {
    result.stage = `setup:profile-${identity}`;
    await command(work, identity, "profile.save", profilePayload(identity, identity === "alice"));
    let profile = (await snapshot(work, identity)).profile;
    await command(work, "admin", "partner.review", { id: profile.id, status: "approved", idVerified: true, idMethod: "Synthetic isolated review", ndaSignedOn: "2020-01-01", reason }, profile.revision);
    profile = (await snapshot(work, identity)).profile;
    if (identity === "alice") {
      await command(work, "admin", "partner.bank.verify", { id: profile.id, bankRevision: profile.bankRevision, reason }, profile.revision);
      profile = (await snapshot(work, identity)).profile;
    }
    partners[identity] = profile;
  }
  const dates = (await work.query("SELECT current_date::text today,(current_date+interval '1 year')::date::text contract_end")).rows[0];
  const capacityLocker = await makeLocker(work, "Synthetic competing reservations");
  await race(workingName, "competing-reservations", [
    draft("alice", "reservation.create", { lockerId: capacityLocker, shareBps: 70, note: "" }),
    draft("bob", "reservation.create", { lockerId: capacityLocker, shareBps: 70, note: "" }),
  ], 1, client => capacityInvariant(client, capacityLocker));
  const manualLocker = await makeLocker(work, "Synthetic reservation versus manual share");
  await race(workingName, "reservation-versus-manual-share", [
    draft("alice", "reservation.create", { lockerId: manualLocker, shareBps: 70, note: "" }),
    draft("admin", "share.add", { partnerId: partners.bob.id, lockerId: manualLocker, shareBps: 70, investmentCents: "7001", startOn: dates.today, endOn: dates.contract_end, contractNo: "SYNTHETIC-RACE-MANUAL", reason }),
  ], 1, client => capacityInvariant(client, manualLocker));
  const paymentLocker = await makeLocker(work, "Synthetic idempotent payments", 1000);
  result.stage = "setup:invoiced-reservation";
  const reserved = await command(work, "alice", "reservation.create", { lockerId: paymentLocker, shareBps: 100, note: "" });
  const reservationRow = async () => (await work.query("SELECT id,revision,gross_cents::text gross,received_cents::text received FROM public.fr_reservations WHERE id=$1", [reserved.entityId])).rows[0];
  let reservation = await reservationRow();
  await command(work, "admin", "reservation.contract", { id: reservation.id, contractNo: "SYNTHETIC-PAYMENT-CONTRACT", contractOn: dates.today, startOn: dates.today, endOn: dates.contract_end, reason }, reservation.revision);
  reservation = await reservationRow();
  await command(work, "admin", "reservation.invoice", { id: reservation.id, invoiceNo: "SYNTHETIC-INVOICE", invoiceOn: dates.today, dueOn: dates.today, reason }, reservation.revision);
  reservation = await reservationRow();
  const partial = draft("admin", "reservation.payment", { id: reservation.id, amountCents: "1", paidOn: dates.today, reference: "SYNTHETIC-PARTIAL", reason }, reservation.revision);
  await race(workingName, "duplicate-partial-payment", [partial, partial], 2, (client, settled) => {
    assert.equal(settled.filter(item => item.status === "fulfilled" && item.value.replayed).length, 1);
    return paymentInvariant(client, reservation.id, partial.requestId, "1", 0);
  });
  reservation = await reservationRow();
  const full = draft("admin", "reservation.payment", { id: reservation.id, amountCents: (BigInt(reservation.gross) - BigInt(reservation.received)).toString(), paidOn: dates.today, reference: "SYNTHETIC-FULL", reason }, reservation.revision);
  await race(workingName, "duplicate-full-payment", [full, full], 2, (client, settled) => {
    assert.equal(settled.filter(item => item.status === "fulfilled" && item.value.replayed).length, 1);
    return paymentInvariant(client, reservation.id, full.requestId, reservation.gross, 1);
  });
  result.stage = "paid-source-snapshots";
  const historicalLocker = await makeLocker(work, "Synthetic large exact cents and historical sources", 10000);
  result.stage = "setup:historical-share-and-months";
  await command(work, "admin", "share.add", { partnerId: partners.alice.id, lockerId: historicalLocker, shareBps: 10000, investmentCents: "9000000000000000", startOn: "2024-01-01", endOn: "2024-06-30", contractNo: "SYNTHETIC-HISTORICAL", reason });
  const monthPayload = (month, cents) => {
    const key = `2024-${String(month).padStart(2, "0")}`;
    const last = new Date(Date.UTC(2024, month, 0)).getUTCDate();
    return { lockerId: historicalLocker, month: key, complete: true, dataUntil: `${key}-${last}`, parcels: 1, parcelRevenueCents: cents, palletsRented: 0, palletPriceCents: "0", otherRevenueCents: "0", extraRows: [], note: "", reason };
  };
  for (let month = 1; month <= 6; month++) await command(work, "admin", "monthly.save", monthPayload(month, "9000000000000000"));
  result.stage = "payout:generate-and-pay";
  await command(work, "admin", "payout.generate", { year: 2024, half: 1, reason });
  const payoutRow = async () => (await work.query("SELECT id,revision,amount_cents::text amount,vat_cents::text vat,gross_cents::text gross FROM public.fr_payouts WHERE partner_id=$1 AND period_start='2024-01-01' AND kind='regular'", [partners.alice.id])).rows[0];
  let payout = await payoutRow();
  assert.equal(payout.amount, "54000000000000000");
  await command(work, "admin", "payout.approve", { id: payout.id, reason }, payout.revision);
  payout = await payoutRow();
  await command(work, "admin", "payout.paid", { id: payout.id, paidOn: dates.today, reference: "SYNTHETIC-PAID-PAYOUT", partnerInvoiceNo: "SYNTHETIC-PARTNER-DOCUMENT", reason }, payout.revision);
  const immutablePaid = (await work.query("SELECT to_jsonb(p)::text value FROM public.fr_payouts p WHERE id=$1", [payout.id])).rows[0].value;
  result.stage = "payout:correct-source-and-preserve-paid";
  const february = (await work.query("SELECT id,revision FROM public.fr_monthly WHERE locker_id=$1 AND month='2024-02-01'", [historicalLocker])).rows[0];
  await command(work, "admin", "monthly.save", monthPayload(2, "8999999999999999"), february.revision);
  await command(work, "admin", "payout.generate", { year: 2024, half: 1, reason });
  assert.equal((await work.query("SELECT to_jsonb(p)::text value FROM public.fr_payouts p WHERE id=$1", [payout.id])).rows[0].value, immutablePaid);
  const adjustment = (await work.query("SELECT amount_cents::text amount,tax_snapshot=(SELECT tax_snapshot FROM public.fr_payouts WHERE id=$2) same_tax FROM public.fr_payouts WHERE partner_id=$1 AND period_start='2024-01-01' AND kind='adjustment'", [partners.alice.id, payout.id])).rows[0];
  assert.equal(adjustment.amount, "-1");
  assert.equal(adjustment.same_tax, true);
  const versionCount = (await work.query("SELECT count(*)::int count FROM public.fr_monthly_versions WHERE monthly_id=$1", [february.id])).rows[0].count;
  assert.ok(versionCount >= 2);
  result.paidSnapshots = { paidUnchangedAfterSourceCorrection: true, sourceVersionsRetained: true, correctionHistoricalTaxPreserved: true, amountAboveSafeIntegerExact: true, negativeAdjustmentExact: true };
  assert.equal((await work.query("SELECT count(*)::int count FROM public.fr_notification_outbox WHERE status<>'disabled'")).rows[0].count, 0);
  result.notificationsDisabled = true;
  result.stage = "populated-backup-restore";
  const beforeRestore = await canonical(work);
  await writeFile(join(runDir, "populated-canonical.json"), JSON.stringify(beforeRestore, null, 2), { flag: "wx" });
  const populatedDump = await backup(workingName, "populated.dump");
  const restored = await restore(control, restoredName, populatedDump, "restore-populated");
  assert.deepEqual(await canonical(restored), beforeRestore);
  result.backupRestore.populated = { ...populatedDump, restoredDatabase: restoredName, exactDataAclAndSequences: true, canonicalEvidence: join(runDir, "populated-canonical.json"), paidRecipientTaxAndSourceSnapshots: true };
  await close(restored);
  await close(work);
  await close(control);
  result.ok = true;
  result.stage = "verified";
}

try {
  await main();
} catch (error) {
  result.ok = false;
  // Never serialize driver errors, connection config, SQL parameters or native
  // argument arrays. Retained native logs contain only native tool output.
  result.failure = { stage: result.stage, name: error?.name || "Error", code: typeof error?.code === "string" ? error.code : null };
  if (result.stage === "initdb-named-pipe") result.failure.constraint = "Named-pipe initdb must work; plaintext password-file fallback is forbidden.";
  process.exitCode = 1;
} finally {
  await Promise.allSettled([...clients].map(close));
  if (startAttempted && binaries && runDir) {
    try {
      await native(binaries.pg_ctl, ["-D", join(runDir, "data"), "-m", "fast", "-w", "-t", "30", "stop"], "pg-ctl-fast-stop");
      started = false;
      result.gracefulStopped = true;
    } catch {
      result.ok = false;
      result.shutdownError = "Graceful pg_ctl fast-stop was not confirmed; inspect the retained cluster before cleanup.";
      process.exitCode = 1;
    }
  } else result.gracefulStopped = !started;
  if (result.gracefulStopped && port) {
    const accepts = await new Promise(resolveProbe => {
      const socket = createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => { socket.destroy(); resolveProbe(true); });
      socket.once("error", () => resolveProbe(false));
      socket.setTimeout(1500, () => { socket.destroy(); resolveProbe(true); });
    });
    result.portClosedAfterStop = !accepts;
    if (accepts) { result.ok = false; process.exitCode = 1; }
  }
  result.finishedAt = new Date().toISOString();
  if (result.unexpectedConnectionError) { result.ok = false; process.exitCode = 1; }
  if (runDir) {
    result.resultPath = join(runDir, "result.json");
    await writeFile(result.resultPath, JSON.stringify(result, null, 2), { flag: "wx" }).catch(() => { process.exitCode = 1; });
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}
