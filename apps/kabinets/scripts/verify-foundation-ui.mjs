import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
if ([app, root].some(folder => [".env", ".env.local", ".env.production", ".env.production.local"]
  .some(file => existsSync(resolve(folder, file))))) throw new Error("Use a clean isolated checkout without private env files.");
const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const { chromium, expect } = require("@playwright/test");
const env = { ...process.env };
for (const key of Object.keys(env)) if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|SECRET|PASSWORD|DATABASE|TOKEN|NODE_OPTIONS|^NEXT_PUBLIC_/i.test(key)) delete env[key];
Object.assign(env, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", IZIPIZI_CABINET_FOUNDATION_PREVIEW: "false" });
if (process.argv.includes("--build")) {
  const result = spawnSync(process.execPath, [next, "build", "--webpack"], { cwd: app, env, stdio: "inherit" });
  if (result.status !== 0) throw new Error("Cabinet foundation build failed.");
}
if (!existsSync(resolve(app, ".next/BUILD_ID"))) throw new Error("Build this clean checkout with --build first.");
const children = [];
const stop = () => { for (const child of children) if (child.exitCode === null) child.kill(); };
process.once("exit", stop);
async function start(preview) {
  const probe = createServer();
  await new Promise(done => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise(done => probe.close(done));
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: app, env: { ...env, IZIPIZI_CABINET_FOUNDATION_PREVIEW: String(preview) }, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  children.push(child);
  const origin = `http://127.0.0.1:${port}`;
  for (let index = 0; index < 100; index++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(origin + "/api/readiness", { signal: AbortSignal.timeout(2000) });
      const state = await response.json();
      if (response.status === 503 && state.ready === false && state.stage === (preview ? "foundation-preview" : "prelaunch")) return origin;
    } catch { /* Only retry the local server being started. */ }
    await sleep(250);
  }
  throw new Error("Local foundation server did not start in the expected mode.");
}
function privateHeaders(response) {
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-robots-tag")).toContain("noindex");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
}
const routes = ["/", "/dalas", "/rezervacijas", "/izmaksas", "/profils", "/pievienoties", "/login", "/registreties", "/parole",
  "/admin", "/admin/pakomati", "/admin/pakomati/jauns", "/admin/pakomati/demo-locker-a", "/admin/partneri",
  "/admin/partneri/demo-partner-a", "/admin/rezervacijas", "/admin/rezervacijas/demo-reservation-a",
  "/admin/registrs", "/admin/izmaksas", "/admin/iestatijumi", "/admin/audits"];
const capture = resolve(app, "test-results/foundation-ui");
const screenshots = process.argv.includes("--screenshots");
if (screenshots) mkdirSync(capture, { recursive: true });
let browser;
try {
  const inactive = await start(false);
  for (const route of ["/", "/login", "/registreties", "/dalas", "/profils", "/izmaksas"]) {
    for (const rsc of [false, true]) {
      const response = await fetch(inactive + route + (rsc ? "?_rsc=foundationprivacy&preview=true" : "?preview=true&role=admin"),
        { headers: rsc ? { RSC: "1" } : {} });
      const body = await response.text();
      expect(response.status).toBe(200);
      privateHeaders(response);
      expect(body).not.toMatch(/partner-[ab]@example\.invalid|PARAUGS-R-001|data-cabinet-foundation-mode/);
      if (!rsc) expect(body).not.toContain('type="password"');
    }
  }
  const hiddenAdmin = await fetch(inactive + "/admin?preview=true&role=admin");
  expect(hiddenAdmin.status).toBe(404);
  const active = await start(true);
  for (const origin of [inactive, active]) {
    const state = await fetch(origin + "/api/readiness");
    expect(state.status).toBe(503);
    expect(await state.json()).toMatchObject({ ready: false, authenticationEnabled: false, partnerDataConnected: false });
    const denied = await fetch(origin + "/api/commands", { method: "POST", headers: { "content-type": "application/json" }, body: '{"fixture":true}' });
    expect(denied.status).toBe(503);
    expect(await denied.json()).toMatchObject({ ok: false, code: "CABINET_NOT_ACTIVATED" });
  }
  for (const route of routes) {
    const response = await fetch(active + route);
    const body = await response.text();
    expect(response.status, route).toBe(200);
    privateHeaders(response);
    expect(body).toContain('data-cabinet-foundation-mode="fixture"');
  }
  for (const route of ["/admin/pakomati/not-a-record", "/admin/partneri/not-a-record", "/admin/rezervacijas/not-a-record"]) {
    expect((await fetch(active + route)).status).toBe(404);
  }
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
  const results = [];
  for (const viewport of [{ width: 1280, height: 1000 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    const unexpected = [], errors = [];
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== active || !["GET", "HEAD"].includes(request.method())) { unexpected.push({ origin: url.origin, method: request.method() }); return route.abort(); }
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    for (const route of routes) {
      await page.goto(active + route, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => document.fonts.ready);
      for (const image of await page.locator("img").all()) {
        await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
      }
      await expect(page.locator('[data-cabinet-foundation-mode="fixture"]')).toHaveCount(1);
      await expect(page.getByRole("note", { name: "Demonstrācijas režīms" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.locator("button:not([disabled])")).toHaveCount(0);
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await expect(page.locator("input:not([readonly]):not([disabled]),textarea:not([readonly]):not([disabled]),select:not([disabled])")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), route).toBe(false);
      if (screenshots && ["/", "/dalas", "/profils", "/admin", "/admin/registrs", "/admin/pakomati/demo-locker-a"].includes(route)) {
        await page.screenshot({ path: resolve(capture, `${route === "/" ? "overview" : route.slice(1).replaceAll("/", "-")}-${viewport.width}.png`), fullPage: true });
      }
    }
    await page.goto(active, { waitUntil: "domcontentloaded" });
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Pāriet uz saturu" });
    await expect(skip).toBeFocused();
    expect(await skip.evaluate(element => parseFloat(getComputedStyle(element).outlineWidth))).toBeGreaterThan(0);
    await page.getByRole("navigation", { name: "Partnera parauga navigācija" }).getByRole("link", { name: "Profils", exact: true }).click();
    await expect(page).toHaveURL(active + "/profils");
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
    results.push({ viewport, routesChecked: routes.length, noOverflow: true, allCommandsDisabled: true, keyboardNavigation: true, syntheticOnly: true });
    await context.close();
  }
  console.log(JSON.stringify({ foundationUi: results, defaultOffHtmlRsc: true, queryCannotEnablePreview: true, readinessRemainsFalse: true,
    noProductionAccess: true, allPassed: true, ...(screenshots ? { screenshots: capture } : {}) }, null, 2));
} finally {
  await browser?.close();
  stop();
  process.removeListener("exit", stop);
}
