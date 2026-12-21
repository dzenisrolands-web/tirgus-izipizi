import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const envFiles = [root, app].flatMap(folder => [
  ".env", ".env.local", ".env.production", ".env.production.local",
].map(name => resolve(folder, name)));
if (envFiles.some(path => existsSync(path))) {
  throw new Error("Refusing a privacy build with local env files. Use a clean isolated checkout.");
}
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|CRON_SECRET|ORDER_TRACKING|DATABASE_URL/i.test(key)) delete env[key];
}
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-privacy-public",
  SUPABASE_SECRET_KEY: "nonfunctional-privacy-service",
  NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  NEXT_PUBLIC_PARTNERS_PAGE_ENABLED: process.argv.includes("--partners-preview") ? "true" : "false",
  PAYSERA_MODE: "test", PAYSERA_PROJECT_ID: "123456",
  PAYSERA_SIGN_PASSWORD: "nonfunctional-privacy-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false",
  ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
  ORDER_TRACKING_SECRET: "nonfunctional-privacy-tracking-key",
});
if (process.argv.includes("--build")) {
  const build = spawnSync(process.execPath, [next, "build"], { cwd: app, env, stdio: "inherit" });
  if (build.status !== 0) throw new Error("Dummy-config privacy build failed.");
}
if (!existsSync(resolve(app, ".next/BUILD_ID"))) throw new Error("Build missing; run with --build.");

const probe = createServer();
await new Promise((done, reject) => {
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", done);
});
const address = probe.address();
if (!address || typeof address === "string") throw new Error("No loopback port available.");
const port = address.port;
await new Promise((done, reject) => probe.close(error => error ? reject(error) : done()));
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: app, env, stdio: ["ignore", "ignore", "ignore"], windowsHide: true,
});
server.on("error", () => { /* Readiness check reports the failure without dumping configuration. */ });
const stop = () => { if (server.exitCode === null) server.kill(); };
process.once("exit", stop);
const origin = `http://127.0.0.1:${port}`;
const results = [];
try {
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw new Error("Local privacy server exited during startup.");
    try {
      const response = await fetch(`${origin}/api/admin/statistics`, { signal: AbortSignal.timeout(2000) });
      await response.arrayBuffer();
      if (response.status === 401) { ready = true; break; }
    } catch { /* Retry only the new loopback server, never a production URL. */ }
    await sleep(250);
  }
  if (!ready) throw new Error("Local protected statistics API did not become ready.");
  const forbidden = ["GMV / 30d", "Rēķini un izmaksas partneriem", "E-pasta abonenti",
    "Bruto pārdošana:", "Izmaksājams:", "PRIVATE_STATISTICS_FIXTURE", "PRIVATE_INVOICE_FIXTURE"];
  const invoicePath = "/admin/rekini/50000000-0000-4000-8000-000000000001";
  for (const pagePath of ["/admin/statistika", "/admin/rekini", invoicePath, "/admin/rekini/parskatisana?period=2020-01-01"]) {
    for (const variant of ["html", "rsc"]) {
      const response = await fetch(`${origin}${pagePath}${variant === "rsc" ? `${pagePath.includes("?") ? "&" : "?"}_rsc=privacy` : ""}`, {
        headers: variant === "rsc" ? { RSC: "1" } : {},
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.text();
      if (response.status !== 200 || forbidden.some(value => body.includes(value))) {
        throw new Error(`Unauthenticated ${variant} response contains private finance data or failed.`);
      }
      if (variant === "rsc" && !response.headers.get("content-type")?.includes("text/x-component")) {
        throw new Error("Expected an actual React Server Component response.");
      }
      results.push({ pagePath, variant, status: response.status, privateDataPresent: false });
    }
  }
  let apiChecks = 0;
  for (const apiPath of ["/api/admin/statistics", "/api/admin/invoices", "/api/admin/invoices/50000000-0000-4000-8000-000000000001", "/api/admin/invoice-reviews"]) {
    for (const headers of [{}, { cookie: "sb-access-token=nonfunctional-fixture" }, { authorization: "Basic fixture" }]) {
      const response = await fetch(`${origin}${apiPath}?is_super_admin=true`, {
        headers, signal: AbortSignal.timeout(15_000),
      });
      const body = await response.text();
      if (response.status !== 401 || response.headers.get("cache-control") !== "private, no-store"
        || body.includes("snapshot") || forbidden.some(value => body.includes(value))) {
        throw new Error("Built finance API did not refuse unverified credentials privately.");
      }
      apiChecks++;
    }
  }
  console.log(JSON.stringify({ localBuiltPrivacyChecks: results, unauthenticatedApiChecks: apiChecks,
    productionAccess: false, allPassed: true }, null, 2));
} finally {
  stop();
  process.removeListener("exit", stop);
}
