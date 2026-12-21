import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const require = createRequire(import.meta.url);
const { chromium, expect } = require("@playwright/test");
if ([root, app].some(folder => [".env", ".env.local", ".env.production", ".env.production.local"]
  .some(file => existsSync(resolve(folder, file))))) throw new Error("Use an isolated checkout without env files.");
if (!existsSync(resolve(app, ".next/BUILD_ID"))) throw new Error("Run verify:statistics-ui first to build dummy assets.");
const env = { ...process.env };
for (const key of Object.keys(env)) if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|CRON_SECRET|ORDER_TRACKING|DATABASE_URL/i.test(key)) delete env[key];
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-privacy-public",
  SUPABASE_SECRET_KEY: "nonfunctional-privacy-service", NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  PAYSERA_MODE: "test", PAYSERA_PROJECT_ID: "123456", PAYSERA_SIGN_PASSWORD: "nonfunctional-privacy-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false", ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
});
const probe = createServer();
await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)],
  { cwd: app, env, stdio: "ignore", windowsHide: true });
server.on("error", () => { /* The bounded loopback readiness probe reports failure. */ });
const stop = () => { if (server.exitCode === null) server.kill(); };
process.once("exit", stop);
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/admin/invoices`, { signal: AbortSignal.timeout(2000) })).status === 401) { ready = true; break; } } catch { /* Loopback only. */ }
    await sleep(250);
  }
  if (!ready) throw new Error("Dummy local server unavailable.");
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
  const results = [];
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
      email: "fixture@example.invalid", app_metadata: { is_super_admin: true }, user_metadata: {}, created_at: "2020-01-01T00:00:00Z" };
    const expires = Math.floor(Date.now() / 1000) + 3600;
    // Invalid syntactic fixture. No real auth service or production session.
    const token = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url") + "."
      + Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: "authenticated" })).toString("base64url") + ".aW52YWxpZA";
    await context.addInitScript(({ user, token, expires }) => {
      if (location.hostname === "127.0.0.1") localStorage.setItem("sb-example-auth-token", JSON.stringify({
        access_token: token, refresh_token: "invalid-fixture", token_type: "bearer", expires_at: expires, expires_in: 3600, user,
      }));
    }, { user, token, expires });
    const seller = "20000000-0000-4000-8000-000000000001", other = "20000000-0000-4000-8000-000000000002";
    const key = "30000000-0000-4000-8000-000000000001:0";
    const original = { seller_id: seller, title: "Fixture product", price: 10, quantity: 1 };
    let revision = 0, edits = [], rejected = false, approved = false, conflict = false;
    let delayRefreshRead = false, delayedRefreshObserved = false;
    const actions = [], audit = [], external = [];
    const view = () => {
      const item = { ...original, ...edits[0]?.changes };
      return { period: "2020-01-01", sourceVersion: "fixture-source", revision, edits, audit,
        sellers: [{ id: seller, name: "Fixture producer" }, { id: other, name: "Other fixture" }],
        lines: approved ? [] : [{ key, orderId: key.split(":")[0], orderNumber: "FIXTURE", original, item,
          blocker: item.vat_rate == null ? "PVN jāapstiprina no dokumenta" : null, rejected,
          rejectionReason: rejected ? "Evidence for rejection" : null, frozen: false }],
        groups: [
          ...approved ? [] : [{ sellerId: seller, sellerName: "Fixture producer", keys: [key],
            blockers: item.vat_rate == null ? ["PVN jāapstiprina no dokumenta"] : [], rejected,
            grossCents: 1000, commissionCents: 173, netCents: 477 }],
          { sellerId: other, sellerName: "Other fixture", keys: [], blockers: ["Other fixture needs separate review"],
            rejected: false, grossCents: null, commissionCents: null, netCents: null },
        ] };
    };
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === "https://example.invalid") {
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.abort();
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-range": "*/0" };
        return route.fulfill({ json: url.pathname === "/auth/v1/user" ? user : [], headers });
      }
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/api/admin/invoice-reviews") {
        if (request.headers().authorization !== `Bearer ${token}`) return route.fulfill({ status: 401, json: { error: "Fixture session required" } });
        if (request.method() === "POST") {
          const body = request.postDataJSON();
          actions.push(body.action);
          if (conflict) { conflict = false; return route.fulfill({ status: 409, json: { error: "Dati mainījušies. Atjauno priekšskatījumu." } }); }
          if (body.revision !== revision || !body.reason) return route.fulfill({ status: 409, json: { error: "Fixture revision refused" } });
          if (body.action === "save") edits = body.edits;
          else {
            if (body.sellerId !== seller) throw new Error("UI targeted a different fixture seller");
            if (body.action === "reject") rejected = true;
            if (body.action === "reopen") rejected = false;
            if (body.action === "approve") approved = true;
          }
          revision++;
          audit.push({ id: revision, action: body.action, reason: body.reason, created_at: "2020-02-01T00:00:00Z",
            actor_id: user.id, before_value: {}, after_value: { revision } });
          return route.fulfill({ json: { ok: true, result: approved ? { invoiceId: "fixture-draft" } : {} } });
        }
        if (delayRefreshRead) {
          delayRefreshRead = false;
          delayedRefreshObserved = true;
          // Network latency fixture: exercise the refresh state instead of relying on local speed.
          await sleep(300);
        }
        return route.fulfill({ json: { ok: true, review: view() } });
      }
      if (!["GET", "HEAD"].includes(request.method())) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    await page.goto(`${origin}/admin/rekini/parskatisana?period=2020-01-01`, { waitUntil: "domcontentloaded" });
    const group = () => page.locator("section").filter({ has: page.getByRole("heading", { name: "Fixture producer", exact: true }) });
    const why = page.getByRole("textbox", { name: "Labojuma vai lēmuma pamatojums" });
    await expect(group()).toBeVisible();
    await why.fill("Evidence for correction");
    await page.getByLabel(`PVN ${key}`, { exact: true }).selectOption("12");
    await expect(group().getByRole("button", { name: "Apstiprināt un izveidot sagatavi" })).toBeDisabled();
    await page.getByRole("button", { name: "Saglabāt labojumus", exact: true }).click();
    await expect(page.getByText("Labojumi saglabāti. Pārbaudi jauno priekšskatījumu.")).toBeVisible();
    await why.fill("Evidence for rejection");
    await group().getByRole("button", { name: "Noraidīt ar iemeslu" }).click();
    if (actions.length !== 1) throw new Error("Decision wrote before confirmation");
    await page.getByRole("button", { name: "Apstiprināt lēmumu" }).click();
    await expect(page.getByText("Grupa noraidīta; pārdošanas vēsture un norēķinu saistības saglabātas.")).toBeVisible();
    await page.getByRole("button", { name: "Noraidīti", exact: true }).click();
    await expect(group()).toBeVisible();
    await why.fill("Evidence for reopening");
    await group().getByRole("button", { name: "Atvērt atkārtotai pārskatīšanai" }).click();
    await page.getByRole("button", { name: "Apstiprināt lēmumu" }).click();
    await expect(page.getByText("Grupa atvērta atkārtotai pārskatīšanai.")).toBeVisible();
    await page.getByRole("button", { name: "Pārskatāmi", exact: true }).click();
    conflict = true;
    await why.fill("Evidence for approval");
    await group().getByRole("button", { name: "Apstiprināt un izveidot sagatavi" }).click();
    await page.getByRole("button", { name: "Apstiprināt lēmumu" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Dati mainījušies" })).toBeVisible();
    await page.getByRole("button", { name: "Atpakaļ", exact: true }).click();
    delayRefreshRead = true;
    const refreshed = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === origin && url.pathname === "/api/admin/invoice-reviews"
        && response.request().method() === "GET" && response.status() === 200;
    });
    const refreshButton = page.getByRole("button", { name: "Atjaunot priekšskatījumu" });
    await refreshButton.click();
    await refreshed;
    // A response alone is insufficient: load() still has to reset the reason and clear busy.
    await expect(refreshButton).toBeEnabled();
    await expect(why).toHaveValue("");
    await why.fill("Fresh approval evidence");
    await expect(why).toHaveValue("Fresh approval evidence");
    const approveButton = group().getByRole("button", { name: "Apstiprināt un izveidot sagatavi" });
    await expect(approveButton).toBeEnabled();
    await approveButton.click();
    expect(actions).toEqual(["save", "reject", "reopen", "approve"]);
    await page.getByRole("button", { name: "Apstiprināt lēmumu" }).click();
    await expect(page.getByText("Izveidota rēķina sagatave. Maksājums nav veikts.")).toBeVisible();
    await expect(group()).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Other fixture", exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    if (overflow || external.length || errors.length) throw new Error("UI overflow, external network attempt or JavaScript error");
    expect(actions).toEqual(["save", "reject", "reopen", "approve", "approve"]);
    expect(delayedRefreshObserved).toBe(true);
    results.push({ viewport, correction: true, rejection: true, reopening: true,
      stalePreviewRefused: true, delayedRefreshSynchronized: true, exactSellerApproval: true,
      auditVisible: audit.length === 4, horizontalOverflow: false });
    await context.close();
  }
  console.log(JSON.stringify({ localMockedReviewUi: results, allPassed: true, productionAccess: false }, null, 2));
} finally {
  await browser?.close();
  stop();
  process.removeListener("exit", stop);
}
