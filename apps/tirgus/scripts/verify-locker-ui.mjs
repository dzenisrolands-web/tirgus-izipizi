import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { lockerUiResponse } from "../tests/fixtures/locker-ui-backend.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
if ([root, app].some(folder => [".env", ".env.local", ".env.production", ".env.production.local"]
  .some(file => existsSync(resolve(folder, file))))) throw new Error("Use an isolated checkout without env files.");
const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const { chromium, expect } = require("@playwright/test");
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|CRON_SECRET|ORDER_TRACKING|DATABASE_URL|NODE_OPTIONS/i.test(key)) delete env[key];
}
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-locker-public",
  SUPABASE_SECRET_KEY: "nonfunctional-locker-service", NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  PAYSERA_MODE: "test", PAYSERA_PROJECT_ID: "123456", PAYSERA_SIGN_PASSWORD: "nonfunctional-locker-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false", ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
  NEXT_PUBLIC_PARTNERS_PAGE_ENABLED: "false", IZIPIZI_LOCKER_UI_FIXTURE: "1",
  NODE_OPTIONS: `--import=${pathToFileURL(resolve(app, "tests/fixtures/locker-ui-backend.mjs")).href}`,
});
if (process.argv.includes("--build")) {
  const build = spawnSync(process.execPath, [next, "build", "--webpack"], { cwd: app, env, stdio: "inherit" });
  if (build.status !== 0) throw new Error("Synthetic locker UI build failed.");
}
if (!existsSync(resolve(app, ".next/BUILD_ID"))) throw new Error("Run with --build in a clean checkout first.");
const probe = createServer();
await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
  { cwd: app, env, stdio: "ignore", windowsHide: true });
server.on("error", () => { /* The readiness loop reports a bounded startup failure. */ });
const stop = () => { if (server.exitCode === null) server.kill(); };
process.once("exit", stop);
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    try {
      const response = await fetch(origin + "/piegade", { signal: AbortSignal.timeout(2000) });
      await response.arrayBuffer();
      if (response.status === 200) { ready = true; break; }
    } catch { /* Retry only the newly created loopback server. */ }
    await sleep(250);
  }
  if (!ready) throw new Error("Local locker UI server unavailable.");
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
  const results = [];
  const screenshots = process.argv.includes("--screenshots");
  const captureFolder = resolve(app, "test-results/locker-ui");
  if (screenshots) mkdirSync(captureFolder, { recursive: true });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    const forbiddenWrites = [], errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === "https://example.invalid") {
        const response = lockerUiResponse(url, { method: request.method(), headers: request.headers() });
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      }
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/security/csp-report") return route.fulfill({ status: 204 });
      if (request.method() === "POST" && url.pathname !== "/api/checkout/quote") {
        forbiddenWrites.push(url.pathname); return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/lockers", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/piegade$/);
    await page.getByRole("button", { name: "Tikai būtiskās", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Sīkdatnes", exact: true })).toHaveCount(0);
    const card = page.locator('[data-locker-id="business_garden"]');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Vērdiņu iela 3");
    await expect(card).toContainText("Starp DEPO un Business Garden.");
    await expect(card.locator('[data-locker-image="photo"]')).toBeVisible();
    await expect(page.locator('#zonas').getByText("Mārupes pakomāts", { exact: true })).toHaveCount(0);
    const locationCards = page.locator('#pakomati [data-locker-status="open"]');
    await expect(locationCards).toHaveCount(8);
    await expect(page.locator('#pakomati [data-locker-status="coming-soon"]')).toHaveCount(2);
    for (const id of ["tinuzi", "kekava"]) {
      const upcoming = page.locator(`[data-locker-id="${id}"]`);
      await expect(upcoming).toContainText("Drīzumā");
      await expect(upcoming.locator("a")).toHaveCount(0);
    }
    if (viewport.width >= 640) {
      const sigulda = await page.locator('[data-locker-id="sigulda"]').boundingBox();
      const dundaga = await page.locator('[data-locker-id="dundaga"]').boundingBox();
      expect(Math.abs(sigulda.y - dundaga.y)).toBeLessThan(2);
      expect(dundaga.x).toBeGreaterThan(sigulda.x);
    }
    const banner = page.locator("[data-franchise-banner]");
    await expect(banner.getByRole("link", { name: "Par franšīzes iespējām" })).toHaveAttribute("href", "/fransize");
    const bannerBelowGrid = await banner.evaluate(element =>
      element.getBoundingClientRect().top > document.querySelector("[data-locker-grid]").getBoundingClientRect().bottom);
    expect(bannerBelowGrid).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    for (const location of await locationCards.all()) {
      const image = location.locator("img");
      await expect(image).toHaveCount(1);
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
    }
    const map = new URL(await card.getByRole("link", { name: /Atvērt kartē/ }).getAttribute("href"));
    for (const [id, filename, alt] of [
      ["dundaga", "dundaga.webp", "IziPizi pakomāts Dundagas tirgū"],
      ["iukstes", "ilukstes-40a.webp", "IziPizi pakomāts Ilūkstes ielā 40A"],
    ]) {
      const location = page.locator(`[data-locker-id="${id}"]`);
      const image = location.locator("img");
      await expect(image).toHaveAttribute("alt", alt);
      await expect(location.locator('[data-locker-image="photo"]')).toHaveCount(1);
      await expect(location.locator("figcaption")).not.toContainText("Ilustratīvs attēls");
      expect(await image.evaluate(element => ({
        fit: getComputedStyle(element).objectFit,
        path: new URL(element.currentSrc).searchParams.get("url") ?? new URL(element.currentSrc).pathname,
      }))).toEqual({ fit: "contain", path: `/images/lockers/${filename}` });
      if (screenshots) await location.screenshot({ path: resolve(captureFolder, `${id}-${viewport.width}.png`) });
    }
    expect(map.searchParams.get("query")).toBe("Vērdiņu iela 3, Mārupe, LV-2167, Latvija");
    if (screenshots) {
      await card.screenshot({ path: resolve(captureFolder, `marupe-${viewport.width}.png`) });
      await page.locator("#pakomati").screenshot({ path: resolve(captureFolder, `locations-${viewport.width}.png`) });
    }
    await card.getByRole("link", { name: /Izvēlēties produktus/ }).click();
    await expect(page).toHaveURL(/\/catalog\?delivery=locker$/);
    await expect(page.getByText("Mārupes pārbaudes produkts", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Grozā/ }).first().click();
    await page.goto(origin + "/cart", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Uz piegādi/ }).click();
    const marupeQuote = page.waitForResponse(response => {
      const request = response.request();
      return new URL(response.url()).pathname === "/api/checkout/quote" && request.method() === "POST"
        && request.postDataJSON()?.deliveryInfo?.locker_id === "business_garden";
    });
    await page.locator('input[name="locker"][value="business_garden"]').check();
    const quoteResponse = await marupeQuote;
    const quote = await quoteResponse.json();
    expect(quoteResponse.status(), JSON.stringify(quote)).toBe(200);
    expect(quote.ok).toBe(true);
    expect(quote.quote).toMatchObject({
      available: true, deliveryFeeCents: 300,
      deliveryInfo: { locker_id: "business_garden", locker_address: "Vērdiņu iela 3", locker_city: "Mārupe" },
    });
    await expect(page.getByText("Groza cenas un piegāde pārbaudītas.", { exact: true })).toBeVisible();
    await page.getByLabel("Vārds, uzvārds *", { exact: true }).fill("Pārbaudes Pircējs");
    await page.getByLabel("Tālrunis *", { exact: true }).fill("+37120000000");
    await page.getByLabel("E-pasts *", { exact: true }).fill("buyer@example.invalid");
    const confirm = page.getByRole("button", { name: /Apstiprināt/ });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByRole("heading", { name: "Pārskats un apmaksa" })).toBeVisible();
    await expect(page.getByText("Vērdiņu iela 3 · 24/7", { exact: true })).toBeVisible();
    await expect(page.getByText("Starp DEPO un Business Garden.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("checkout_draft")).lockerId)).toBe("business_garden");
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error("Locker checkout overflow.");
    if (screenshots) await page.screenshot({ path: resolve(captureFolder, `confirmation-${viewport.width}.png`), fullPage: true });
    expect(forbiddenWrites).toEqual([]);
    expect(errors).toEqual([]);
    results.push({ viewport, correctMarupeAddress: true, mapsLink: true, allEightImagesLoaded: true, duplicateListAbsent: true,
      upcomingNestePoints: true, siguldaDundagaAdjacent: viewport.width >= 640, franchiseBannerBelowPoints: true,
      approvedDundagaAndIlukstesPhotosUncropped: true,
      catalogToCart: true, canonicalQuoteAndConfirmation: true, realOrderCreated: false });
    await context.close();
  }
  console.log(JSON.stringify({ lockerUi: results, allPassed: true, productionAccess: false,
    ...(screenshots ? { screenshots: captureFolder } : {}) }, null, 2));
} finally {
  await browser?.close();
  stop();
  process.removeListener("exit", stop);
}
