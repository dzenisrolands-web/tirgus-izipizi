import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "../../node_modules/playwright/index.mjs";

const base = process.env.DEMO_VERIFY_URL ?? "http://127.0.0.1:3108";
const local = !process.env.DEMO_VERIFY_URL;
const server = local ? spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
  env: { ...process.env, DEMO_PORT: "3108" }, stdio: ["ignore", "pipe", "pipe"],
}) : null;
let browser;
try {
  if (server) await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Demo server startup timeout")), 10000);
    server.stdout.on("data", () => { clearTimeout(timer); resolve(); });
    server.on("error", error => { clearTimeout(timer); reject(error); });
    server.on("exit", code => { clearTimeout(timer); if (code) reject(new Error(`Server exited ${code}`)); });
  });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const errors = [], external = [], mutations = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const req = route.request();
    if (req.method() !== "GET") mutations.push(req.url());
    if (new URL(req.url()).origin !== new URL(base).origin) {
      external.push(req.url()); return route.abort();
    }
    return route.continue();
  });
  await page.goto(base);
  const options = await page.locator("#scenario option").evaluateAll(nodes => nodes.map(n => n.value));
  assert.equal(options.length, 17);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scenario of options) {
      await page.selectOption("#scenario", scenario);
      assert.equal(await page.locator("#scenario").inputValue(), scenario);
      assert(await page.locator("#page-title").isVisible());
      assert(await page.locator("body").evaluate(el => el.scrollWidth <= window.innerWidth), `Overflow: ${scenario}/${width}`);
      if (scenario === "partial") {
        assert.match(await page.locator("#summary").innerText(), /2 no 3/);
        assert.equal(await page.locator(".pin:visible").count(), 2);
      }
      if (scenario === "expired") assert.equal(await page.locator(".pin:visible").count(), 0);
      if (scenario === "complete" || scenario === "courier") {
        assert.match(await page.locator("#summary").innerText(), /Pasūtījums ir pabeigts/);
        assert.doesNotMatch(await page.locator("#summary").innerText(), /0 no 0/);
      }
      if (scenario === "product") {
        const average = await page.locator(".average").innerText();
        assert.match(average, /26,5 h/);
        assert.doesNotMatch(average, /pasūtījum|izlas|novērojum|count|sample/i);
      }
      if (scenario === "productNoHistory") assert.equal(await page.locator(".average:visible").count(), 0);
      if (scenario === "partial" || scenario === "product") {
        const path = join(tmpdir(), `tirgus-demo-${scenario}-${width}.png`);
        await page.screenshot({ path, fullPage: true });
        console.log(`SCREENSHOT ${path}`);
      }
    }
  }
  await page.goto(`${base}/?scenario=email`);
  await page.locator(".email-cta").click();
  assert.equal(new URL(page.url()).searchParams.get("scenario"), "partial");
  await page.goto(`${base}/?scenario=manualCode`);
  await page.locator('[data-demo-action="manual_confirm"]').click();
  await page.locator("#manual-code-input").fill("DEMO-4826");
  await page.locator('[data-demo-action="manual_save"]').click();
  assert.match(await page.locator("#merchant-code").innerText(), /DEMO-4826/);
  assert.doesNotMatch(await page.locator("#recipient-demo").innerText(), /DEMO-4826/);
  await page.locator('[data-demo-action="manual_deposit"]').click();
  assert.match(await page.locator("#recipient-demo").innerText(), /DEMO-4826/);
  assert.match(await page.locator("#recipient-demo").innerText(), /Gatavs saņemšanai/);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(mutations, []);
  console.log(`PASS: 17 scenarios × 2 viewports, manual admin-code visibility, email entry, zero API/mutation/external requests`);
} finally {
  await browser?.close();
  server?.kill();
}
