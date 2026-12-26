import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as netServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { dirname, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../.."), cabinet = resolve(root, "apps/kabinets");
const require = createRequire(import.meta.url);
const { chromium, expect } = require("@playwright/test");
const next = require.resolve("next/dist/bin/next");
for (const folder of [root, app, cabinet]) {
  if ([".env", ".env.local", ".env.production", ".env.production.local"].some(file => existsSync(resolve(folder, file)))) {
    throw new Error("Use a clean isolated checkout without env files.");
  }
}
const env = { ...process.env };
for (const key of Object.keys(env)) if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|CRON_SECRET|ORDER_TRACKING|DATABASE_URL/i.test(key)) delete env[key];
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-privacy-public",
  SUPABASE_SECRET_KEY: "nonfunctional-privacy-service", NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  NEXT_PUBLIC_PARTNERS_PAGE_ENABLED: "true",
  PAYSERA_MODE: "test", PAYSERA_PROJECT_ID: "123456", PAYSERA_SIGN_PASSWORD: "nonfunctional-privacy-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false", ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
});
function build(command, cwd) {
  const result = spawnSync(process.execPath, command, { cwd, env, stdio: "inherit" });
  if (result.status !== 0) throw new Error("Dummy partner-entry build failed.");
}
if (process.argv.includes("--build")) build([resolve(app, "scripts/verify-statistics-privacy.mjs"), "--build", "--partners-preview"], app);
if (process.argv.includes("--build") || process.argv.includes("--build-cabinet")) build([next, "build"], cabinet);
for (const folder of [app, cabinet]) if (!existsSync(resolve(folder, ".next/BUILD_ID"))) throw new Error("Run with --build first.");
const children = [], servers = [];
const stop = () => { for (const child of children) if (child.exitCode === null) child.kill(); for (const server of servers) server.close(); };
process.once("exit", stop);
async function start(folder, readiness, status) {
  const probe = netServer();
  await new Promise(done => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise(done => probe.close(done));
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: folder, env, stdio: "ignore", windowsHide: true });
  child.on("error", () => { /* The bounded readiness loop reports failure. */ });
  children.push(child);
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(origin + readiness, { signal: AbortSignal.timeout(2000) });
      await response.arrayBuffer();
      if (response.status === status) return origin;
    } catch { /* Only this loopback target is retried. */ }
    await sleep(250);
  }
  throw new Error("Local partner-entry server unavailable.");
}
async function startMarketing(folder) {
  const base = realpathSync(folder);
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
    ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2" };
  const server = httpServer((req, res) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
      let pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      if (pathname.includes("\\") || pathname.split("/").some(part => part.startsWith("."))) { res.writeHead(404).end(); return; }
      if (pathname === "/") pathname = "/index.html";
      if (!extname(pathname)) pathname += ".html";
      const file = realpathSync(resolve(base, "." + pathname));
      if (!file.startsWith(base + sep) || !types[extname(file)]) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "Content-Type": types[extname(file)] + ([".html", ".css", ".js", ".json"].includes(extname(file)) ? "; charset=utf-8" : "") });
      res.end(req.method === "HEAD" ? undefined : readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
let browser;
try {
  const marketOrigin = await start(app, "/api/admin/statistics", 401);
  const cabinetOrigin = await start(cabinet, "/api/readiness", 503);
  const marketingIndex = process.argv.indexOf("--marketing-root");
  const marketingOrigin = marketingIndex >= 0 ? await startMarketing(resolve(process.argv[marketingIndex + 1])) : null;
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
  const screenshots = process.argv.includes("--screenshots");
  const captureFolder = resolve(app, "test-results/partner-entry-ui");
  if (screenshots) mkdirSync(captureFolder, { recursive: true });
  const results = [];
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    const origins = new Set([marketOrigin, cabinetOrigin, marketingOrigin].filter(Boolean));
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.abort();
      if (url.origin === "https://example.invalid") return route.fulfill({
        json: [], headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-range": "*/0" },
      });
      if (!origins.has(url.origin) || url.pathname.startsWith("/_next/image")) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    await page.goto(marketOrigin + "/", { waitUntil: "domcontentloaded" });
    const home = page.locator('[data-partner-invitation="home"]');
    const footer = page.locator('[data-partner-invitation="footer"]');
    await expect(home).toBeVisible({ timeout: 20000 });
    await expect(footer).toHaveCount(1);
    await expect(page.locator('header a[href*="/partneriem"]')).toHaveCount(0);
    const href = await home.getByRole("link", { name: "Nāc pulkā!", exact: true }).getAttribute("href");
    if (screenshots) await home.screenshot({ path: resolve(captureFolder, `invitation-${viewport.width}.png`) });
    if (new URL(href, marketOrigin).searchParams.get("no") !== "tirgus") throw new Error("Home attribution missing.");
    if (new URL(href, marketOrigin).pathname !== "/fransize") throw new Error("Native partner destination missing.");
    if (!await page.evaluate(() => !!(document.querySelector('[data-partner-invitation="home"]')
      .compareDocumentPosition(document.querySelector("footer")) & Node.DOCUMENT_POSITION_FOLLOWING))) throw new Error("Home CTA is not before footer.");
    await page.goto(marketOrigin + new URL(href, marketOrigin).pathname + new URL(href, marketOrigin).search, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pārtikas pakomāta franšīze");
    for (const path of ["/cart", "/pay", "/admin/rekini", "/dashboard", "/login", "/pasutijums/invalid"]) {
      await page.goto(marketOrigin + path, { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-partner-invitation]")).toHaveCount(0);
    }
    for (const path of ["/", "/login", "/registreties"]) {
      const response = await page.goto(cabinetOrigin + path, { waitUntil: "domcontentloaded" });
      if (response.status() !== 200 || !response.headers()["x-robots-tag"]?.includes("noindex")
        || response.headers()["x-frame-options"] !== "DENY" || !response.headers()["cache-control"]?.includes("no-store")) {
        throw new Error("Cabinet entry headers failed.");
      }
      await expect(page.getByText("Piekļuve tiek sagatavota", { exact: true })).toBeVisible();
      await expect(page.locator("input, form")).toHaveCount(0);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error("Cabinet overflow.");
    }
    const readiness = await context.request.get(cabinetOrigin + "/api/readiness");
    if (readiness.status() !== 503 || (await readiness.json()).ready !== false) throw new Error("Cabinet falsely reports ready.");
    if (screenshots) await page.screenshot({ path: resolve(captureFolder, `cabinet-${viewport.width}.png`), fullPage: true });
    if (marketingOrigin) {
      await page.goto(marketingOrigin + "/partneriem" + new URL(href, marketOrigin).search, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Vietējais kļūst tuvāks");
      await expect(page.locator("#cabinet-login")).toBeHidden();
      await expect(page.locator('a[href^="mailto:rolands.dzenis@izipizi.lv"]').first()).toBeAttached();
      await expect(page.locator("form, input")).toHaveCount(0);
      if (new URL(page.url()).searchParams.get("utm_campaign") !== "partneri") throw new Error("Landing attribution lost.");
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error("Landing overflow.");
      if (screenshots) await page.screenshot({ path: resolve(captureFolder, `landing-${viewport.width}.png`), fullPage: true });
    }
    if (errors.length) throw new Error("Uncaught JavaScript errors in partner-entry check.");
    results.push({ viewport, homeAndFooterInvitation: true, protectedRoutesSuppressed: true,
      cabinetPrelaunchHonest: true, noCredentialForm: true, cabinetSecurityHeaders: true,
      nativeFranchiseLanding: true, legacyMarketingLandingFixture: marketingOrigin ? true : "not_configured" });
    await context.close();
  }
  console.log(JSON.stringify({ partnerEntryUi: results, productionAccess: false, privatePartnerDataTested: false, allConfiguredChecksPassed: true,
    ...(screenshots ? { screenshots: captureFolder } : {}) }, null, 2));
} finally {
  await browser?.close();
  stop();
  process.removeListener("exit", stop);
}
