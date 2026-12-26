import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { franchiseFixtureResponse, franchiseFixtureSession } from "../tests/fixtures/franchise-ui-backend.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), ".."), root = resolve(app, "../..");
if ([root, app].some(folder => [".env", ".env.local", ".env.production", ".env.production.local"]
  .some(file => existsSync(resolve(folder, file))))) throw new Error("Use a clean isolated checkout without env files.");
const require = createRequire(import.meta.url), next = require.resolve("next/dist/bin/next");
const { chromium, expect } = require("@playwright/test");
const env = { ...process.env };
for (const key of Object.keys(env)) if (/SUPABASE|RESEND|ESTERIA|PAYSERA|VAPID|CRON_SECRET|ORDER_TRACKING|DATABASE_URL|NODE_OPTIONS/i.test(key)) delete env[key];
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-franchise-public", SUPABASE_SECRET_KEY: "nonfunctional-franchise-service",
  NEXT_PUBLIC_SITE_URL: "https://example.invalid", NEXT_PUBLIC_PARTNERS_PAGE_ENABLED: "true", FRANCHISE_ENTRY_ENABLED: "true",
  PAYSERA_MODE: "test", PAYSERA_PROJECT_ID: "123456", PAYSERA_SIGN_PASSWORD: "nonfunctional-franchise-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false", ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
  IZIPIZI_FRANCHISE_UI_FIXTURE: "1",
  NODE_OPTIONS: `--import=${pathToFileURL(resolve(app, "tests/fixtures/franchise-ui-backend.mjs")).href}`,
});
if (process.argv.includes("--build")) {
  // Build workers convert execArgv to NODE_OPTIONS, where the WASM flag is
  // forbidden. The synthetic database is lazy and not opened during the build.
  const result = spawnSync(process.execPath, [next, "build", "--webpack"], { cwd: app, env, stdio: "inherit" });
  if (result.status !== 0) throw new Error("Synthetic franchise build failed.");
}
if (!existsSync(resolve(app, ".next/BUILD_ID"))) throw new Error("Run with --build first.");
const probe = createServer();
await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["--no-wasm-code-gc", next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
  { cwd: app, env, stdio: "ignore", windowsHide: true });
server.on("error", () => {});
const stop = () => { if (server.exitCode === null) server.kill(); };
process.once("exit", stop);
const screenshots = process.argv.includes("--screenshots"), capture = resolve(app, "test-results/franchise-ui");
if (screenshots) mkdirSync(capture, { recursive: true });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      const response = await fetch(origin + "/api/fransize/readiness", { signal: AbortSignal.timeout(3000) });
      const value = await response.json();
      if (response.status === 200 && value.ready) { ready = true; break; }
    } catch { /* Loopback startup only. */ }
    await sleep(250);
  }
  if (!ready) throw new Error("Synthetic franchise server unavailable.");
  for (const route of ["/fransize/login", "/fransize/registreties", "/fransize/kabinets", "/admin/fransize"]) {
    for (const rsc of [false, true]) {
      const response = await fetch(origin + route + (rsc ? "?_rsc=privacy" : ""), { headers: rsc ? { RSC: "1" } : {} });
      const body = await response.text();
      if (response.status !== 200 || !response.headers.get("x-robots-tag")?.includes("noindex")
        || !response.headers.get("cache-control")?.includes("no-store")
        || /PRIVATE_FRANCHISE|alice@example.invalid|bob@example.invalid/.test(body)) throw new Error("Private franchise HTML/RSC boundary failed.");
    }
  }
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
  const results = [];
  for (const viewport of [{ width: 1280, height: 1000 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    const actor = viewport.width === 1280 ? "alice" : viewport.width === 768 ? "carol" : "bob";
    const mode = { ready: true, signupSession: false };
    const authCalls = [], applicationWrites = [], reviewWrites = [], forbidden = [], errors = [];
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    async function routes(target, user, state) {
      await target.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin === "https://example.invalid") {
          if (url.pathname === "/auth/v1/authorize") {
            const redirect = new URL(url.searchParams.get("redirect_to"));
            expect(redirect.origin).toBe(origin);
            expect(redirect.pathname).toBe("/auth/callback");
            expect(redirect.searchParams.get("next")).toBe("/fransize/kabinets?no=tirgus");
            const callback = new URL(origin + "/auth/callback?next=%2Ffransize%2Fkabinets%3Fno%3Dtirgus");
            if (url.searchParams.has("code_challenge")) callback.searchParams.set("code", "fixture-code");
            else {
              const session = franchiseFixtureSession(user);
              callback.hash = new URLSearchParams({
                access_token: session.access_token, refresh_token: session.refresh_token,
                token_type: "bearer", expires_in: "3600", type: "signup",
              }).toString();
            }
            return route.fulfill({ status: 302, headers: { location: callback.href } });
          }
          if (request.method() === "POST") authCalls.push({ path: url.pathname, body: request.postDataJSON() });
          const response = await franchiseFixtureResponse(url, { method: request.method(), headers: request.headers(), body: request.postData() },
            { browserAuth: true, user, signupSession: state.signupSession });
          return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
        }
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/api/security/csp-report") return route.fulfill({ status: 204 });
        if (url.pathname === "/api/fransize/readiness" && !state.ready) return route.fulfill({ status: 503, json: { ready: false, version: "franchise-entry-v2" } });
        if (request.method() === "POST") {
          if (url.pathname === "/api/fransize/application") applicationWrites.push(request.postDataJSON());
          else if (url.pathname === "/api/admin/fransize") reviewWrites.push(request.postDataJSON());
          else { forbidden.push(url.pathname); return route.abort(); }
        }
        return route.continue();
      });
    }
    await routes(context, actor, mode);
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Tikai būtiskās", exact: true }).click();
    const invitation = page.locator('[data-partner-invitation="home"]');
    await expect(invitation).toHaveCount(1);
    await expect(invitation.getByRole("heading")).toHaveText("Pārtikas pakomāta franšīze");
    const headerCta = page.locator('[data-partner-invitation="header"]');
    await expect(headerCta).toHaveText("Uzzini par pakomāta franšīzi");
    await expect(headerCta).toHaveAttribute("href", "/fransize?no=tirgus");
    const headerPosition = await headerCta.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { right: rect.right, top: rect.top, textFits: element.scrollWidth <= element.clientWidth };
    });
    expect(headerPosition.right).toBeGreaterThan(viewport.width / 2);
    expect(headerPosition.top).toBeLessThan(100);
    expect(headerPosition.textFits).toBe(true);
    await headerCta.focus();
    expect(await headerCta.evaluate(element => parseFloat(getComputedStyle(element).outlineWidth))).toBeGreaterThan(0);
    if (screenshots) await page.locator("[data-network-bar]").screenshot({ path: resolve(capture, `header-${viewport.width}.png`) });
    const homeLogo = invitation.locator("img");
    await homeLogo.scrollIntoViewIfNeeded();
    await expect.poll(() => homeLogo.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
    await expect(page.locator('[data-partner-invitation="footer"] a')).toHaveAttribute("href", "/fransize?no=tirgus");
    if (screenshots) await invitation.screenshot({ path: resolve(capture, `home-${viewport.width}.png`) });
    await headerCta.click();
    await expect(page).toHaveURL(origin + "/fransize?no=tirgus");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pārtikas pakomāta franšīze");
    await expect(page.getByRole("heading", { name: "Tu pazīsti savu pilsētu, mēs to savienosim ar vienotu tīklu.", exact: true })).toBeVisible();
    await expect(page.locator('a[href="mailto:birojs@izipizi.lv"]').first()).toBeVisible();
    for (const image of await page.locator('main img[src*="franchise"], main img[srcset*="franchise"]').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
    }
    const applyAnchor = page.locator('a[href="#pieteikties"]');
    await applyAnchor.focus();
    expect(await applyAnchor.evaluate(element => parseFloat(getComputedStyle(element).outlineWidth))).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    expect(await page.locator("main").innerText()).not.toMatch(/18,25|13,25|Vēl 5 pakomāti/);
    if (screenshots) await page.screenshot({ path: resolve(capture, `information-${viewport.width}.png`), fullPage: true });
    mode.ready = false;
    await page.goto(origin + "/fransize/registreties?no=tirgus", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Partneru reģistrācija un pieteikumu pieņemšana pašlaik nav pieejama/)).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    mode.ready = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByLabel("E-pasts", { exact: true }).fill(`${actor}@example.invalid`);
    await page.getByLabel("Parole", { exact: true }).fill("nonfunctional-fixture-password");
    await page.getByRole("button", { name: "Izveidot kontu", exact: true }).click();
    await expect(page.getByText(/Pārbaudi savu e-pastu un apstiprini adresi/)).toBeVisible();
    expect(applicationWrites).toHaveLength(0);
    mode.signupSession = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByLabel("E-pasts", { exact: true }).fill(`${actor}@example.invalid`);
    await page.getByLabel("Parole", { exact: true }).fill("nonfunctional-fixture-password");
    await page.getByRole("button", { name: "Izveidot kontu", exact: true }).click();
    await page.getByRole("link", { name: "Turpināt uz pieteikumu" }).click();
    await page.goto(origin + "/fransize?no=tirgus#pieteikties", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await page.getByLabel("Kontaktpersona *", { exact: true }).fill(`PRIVATE_FRANCHISE_${viewport.width}`);
    await page.getByLabel("Tālrunis *", { exact: true }).fill("+37120000000");
    await page.getByLabel("Pilsēta *", { exact: true }).fill("Mārupe");
    await page.getByRole("checkbox").check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    await page.getByRole("button", { name: "Iesniegt pieteikumu", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pieteikums izskatīšanā" })).toBeVisible();
    expect(applicationWrites).toHaveLength(1);
    expect(applicationWrites[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(applicationWrites[0]).not.toHaveProperty("user_id");
    expect(applicationWrites[0].source).toBe("tirgus");
    expect(applicationWrites[0].website).toBe("");
    if (screenshots) await page.screenshot({ path: resolve(capture, `pending-${viewport.width}.png`), fullPage: true });
    const adminContext = await browser.newContext({ viewport, serviceWorkers: "block" });
    await routes(adminContext, "admin", { ready: true, signupSession: true });
    await adminContext.addInitScript(session => {
      if (location.hostname === "127.0.0.1") localStorage.setItem("sb-example-auth-token", JSON.stringify(session));
    }, franchiseFixtureSession("admin"));
    const admin = await adminContext.newPage();
    admin.on("pageerror", error => errors.push(error.message));
    await admin.goto(origin + "/admin/fransize", { waitUntil: "domcontentloaded" });
    const item = admin.locator("article").filter({ has: admin.getByRole("heading", { name: `PRIVATE_FRANCHISE_${viewport.width}`, exact: true }) });
    async function decide(label, reason) {
      await item.getByRole("button", { name: label, exact: true }).click();
      const confirm = admin.getByRole("button", { name: "Apstiprināt lēmumu", exact: true });
      await expect(confirm).toBeDisabled();
      await admin.getByLabel("Lēmuma pamatojums *", { exact: true }).fill(reason);
      await admin.getByRole("checkbox").check();
      await confirm.click();
      await expect(admin.getByText(/Lēmums saglabāts/)).toBeVisible();
      await expect(admin.getByRole("button", { name: "Atjaunot sarakstu", exact: true })).toBeEnabled();
    }
    await decide("Apstiprināt", "Pārbaudīts izolētajā testā");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Pieteikums apstiprināts" })).toBeVisible();
    await decide("Apturēt piekļuvi", "Apturēšana izolētajā testā");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Piekļuve apturēta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Iesniegt pieteikumu", exact: true })).toHaveCount(0);
    await decide("Atjaunot piekļuvi", "Atjaunošana izolētajā testā");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Pieteikums apstiprināts" })).toBeVisible();
    const signupCalls = authCalls.filter(call => call.path === "/auth/v1/signup");
    expect(signupCalls).toHaveLength(2);
    expect(signupCalls.every(call => !call.body.data?.role)).toBe(true);
    expect(reviewWrites).toHaveLength(3);
    const loginContext = await browser.newContext({ viewport, serviceWorkers: "block" });
    await routes(loginContext, actor, mode);
    const loginPage = await loginContext.newPage();
    loginPage.on("pageerror", error => errors.push(error.message));
    await loginPage.goto(origin + "/fransize/login?no=tirgus&next=https%3A%2F%2Fexternal.invalid", { waitUntil: "domcontentloaded" });
    await loginPage.getByLabel("E-pasts", { exact: true }).fill(`${actor}@example.invalid`);
    await loginPage.getByLabel("Parole", { exact: true }).fill("nonfunctional-fixture-password");
    await loginPage.getByRole("button", { name: "Pieslēgties", exact: true }).click();
    await expect(loginPage).toHaveURL(origin + "/fransize/kabinets?no=tirgus");
    await expect(loginPage.getByRole("heading", { name: "Pieteikums apstiprināts" })).toBeVisible();
    await loginContext.close();
    const oauthContext = await browser.newContext({ viewport, serviceWorkers: "block" });
    await routes(oauthContext, actor, mode);
    const oauthPage = await oauthContext.newPage();
    oauthPage.on("pageerror", error => errors.push(error.message));
    await oauthPage.goto(origin + "/fransize/login?no=tirgus", { waitUntil: "domcontentloaded" });
    await oauthPage.getByRole("button", { name: "Turpināt ar Google", exact: true }).click();
    await expect(oauthPage).toHaveURL(origin + "/fransize/kabinets?no=tirgus", { timeout: 15000 });
    await expect(oauthPage.getByRole("heading", { name: "Pieteikums apstiprināts" })).toBeVisible();
    await oauthContext.close();
    for (const current of [page, admin]) if (await current.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error("Franchise UI overflow.");
    expect(forbidden).toEqual([]);
    expect(errors).toEqual([]);
    results.push({ viewport, unavailableSignupBlocked: true, emailAndSessionStatesHonest: true,
      sourcePreservedAcrossAuth: true, offerAndMediaChecked: true, homepageSingleInvitation: true, keyboardFocusChecked: true, authenticatedOfferForm: true,
      realSyntheticSubmission: true, approvalSuspendResume: true, passwordLogin: true, googleCallback: true, rolesUnchanged: true });
    await adminContext.close();
    await context.close();
  }
  console.log(JSON.stringify({ franchiseUi: results, privateHtmlRscChecked: true, productionAccess: false, allPassed: true }, null, 2));
} finally {
  await browser?.close();
  stop();
  process.removeListener("exit", stop);
}
