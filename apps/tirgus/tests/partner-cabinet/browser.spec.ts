import { test, expect, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { CabinetAction, CabinetResponse, Payout, Snapshot } from "../../lib/partner-cabinet/contract";
import { cabinetDatabase, createLocker, enableCabinet, snapshot, syntheticIban } from "./harness";
import { createCabinetHttpAdapter, type UserIdentity } from "./http-adapter";

const configuredBase = process.env.CABINET_UI_BASE_URL;
function loopbackBase(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("CABINET_UI_BASE_URL must be only a parent-owned loopback server origin");
  }
  return url.origin;
}
const base = configuredBase ? loopbackBase(configuredBase) : "";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
test.use({
  launchOptions: existsSync(chrome) ? { executablePath: chrome } : {},
  actionTimeout: 15_000, navigationTimeout: 20_000,
});
test.skip(!configuredBase, "Optional UI integration requires the parent's CABINET_UI_BASE_URL; this suite never starts a server.");
test.describe.configure({ mode: "serial" });

const partnerBase = "/fransize/kabinets";
const adminBase = "/admin/fransize";
const legalName = "=SYNTHETIC-UI-PARTNER";
const iban = syntheticIban("123456");
const lockerName = "Sintētisks UI pakomāts";
const contractNo = "=SYNTHETIC-UI-CONTRACT";
const invoiceNo = "SYNTHETIC-UI-INVOICE";
const payoutReference = "SYNTHETIC-UI-PAYOUT";
const reason = "Synthetic browser-only review evidence";
const partnerViews = [
  ["overview", partnerBase, "Pārskats"],
  ["profile", `${partnerBase}/profils`, "Profils"],
  ["catalog", `${partnerBase}/dalas`, "Daļas"],
  ["reservations", `${partnerBase}/rezervacijas`, "Rezervācijas"],
  ["payouts", `${partnerBase}/izmaksas`, "Izmaksas"],
  ["application", `${partnerBase}/pieteikums`, "Pieteikums"],
] as const;
const adminViews = [
  ["overview", `${adminBase}/uzskaite`, "Kopskats"],
  ["partners", `${adminBase}/partneri`, "Partneri"],
  ["lockers", `${adminBase}/pakomati`, "Pakomāti"],
  ["reservations", `${adminBase}/rezervacijas`, "Rezervācijas"],
  ["registry", `${adminBase}/registrs`, "Daļu reģistrs"],
  ["monthly", `${adminBase}/menesi`, "Mēneša dati"],
  ["payouts", `${adminBase}/izmaksas`, "Izmaksas"],
  ["settings", `${adminBase}/iestatijumi`, "Iestatījumi"],
  ["audit", `${adminBase}/audits`, "Audits"],
  ["applications", `${adminBase}/pieteikumi`, "Pieteikumi"],
] as const;

function commandForm(page: Page, action: CabinetAction) {
  return page.locator(`form[data-command="${action}"]`);
}
function boundedContext(context: BrowserContext) {
  context.setDefaultTimeout(15_000);
  context.setDefaultNavigationTimeout(20_000);
  return context;
}
async function fill(form: Locator, fields: Record<string, string | boolean>) {
  for (const [name, value] of Object.entries(fields)) {
    const input = form.locator(`[name="${name}"]`);
    if (typeof value === "boolean") await input.setChecked(value);
    else if (await input.evaluate(element => element.tagName === "SELECT")) await input.selectOption(value);
    else await input.fill(value);
  }
}
async function submit(page: Page, form: Locator, action: CabinetAction, title: string) {
  const responsePromise = page.waitForResponse(response => {
    const request = response.request();
    if (request.method() !== "POST" || !/\/api\/(?:admin\/)?fransize\/cabinet(?:\?|$)/.test(response.url())) return false;
    try { return request.postDataJSON()?.action === action; } catch { return false; }
  });
  void responsePromise.catch(() => undefined);
  await form.getByRole("button", { name: title, exact: true }).click();
  const response = await responsePromise;
  const body = await response.json() as CabinetResponse | { error?: string };
  expect(response.status(), JSON.stringify(body)).toBe(200);
  expect(body).toHaveProperty("ok", true);
  await expect.poll(async () => await form.count() === 0 || await form.getAttribute("aria-busy") === "false").toBe(true);
  return body as CabinetResponse;
}
async function openDisclosure(page: Page, title: string) {
  const details = page.locator("details").filter({ has: page.getByText(title, { exact: true }) }).first();
  if (!await details.evaluate(element => (element as HTMLDetailsElement).open)) {
    await details.locator("summary").first().click();
  }
}
async function dismissCookies(page: Page) {
  const essential = page.getByRole("button", { name: "Tikai būtiskās", exact: true });
  if (await essential.count()) await essential.click();
}
async function go(page: Page, path: string) {
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("navigation", { name: path.startsWith(adminBase) ? "Franšīzes administrēšana" : "Partnera kabinets", exact: true })).toBeVisible();
  expect(await page.evaluate(async () => "serviceWorker" in navigator
    ? (await navigator.serviceWorker.getRegistrations()).length : 0), "Offline fixture must not have a service worker bypassing page.route").toBe(0);
  await dismissCookies(page);
}
async function responsiveNavigation(
  page: Page, scope: "partner" | "admin", views: readonly (readonly [string, string, string])[], info: TestInfo,
) {
  const navigation = page.getByRole("navigation", { name: scope === "admin" ? "Franšīzes administrēšana" : "Partnera kabinets", exact: true });
  for (const width of [390, 768, 1280]) {
    console.info(`[native-ui] responsive ${scope} ${width}px`);
    await page.setViewportSize({ width, height: 900 });
    for (const [view, path, label] of views) {
      await navigation.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(`${base}${path}`);
      await expect(navigation.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByText("Pārbaudām piekļuvi…", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= window.innerWidth + 1),
        `${scope}/${view} overflows the ${width}px document`).toBe(true);
      await navigation.getByRole("link").first().focus();
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement?.matches(":focus-visible"))).toBe(true);
      await page.screenshot({ path: info.outputPath(`${scope}-${view}-${width}.png`), animations: "disabled" });
    }
  }
}
async function downloadedCsv(page: Page, button: Locator, info: TestInfo, filename: string) {
  const pending = page.waitForEvent("download");
  await button.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(filename);
  const path = info.outputPath(filename);
  await download.saveAs(path);
  const bytes = readFileSync(path);
  expect([...bytes.subarray(0, 3)]).toEqual([239, 187, 191]);
  const text = bytes.toString("utf8");
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text).toContain(`"'${legalName}"`);
  return text;
}
function decimal(cents: string) {
  const value = BigInt(cents);
  return `${value / BigInt(100)}.${(value % BigInt(100)).toString().padStart(2, "0")}`;
}

test("full synthetic native UI ledger lifecycle, private exports and all responsive cabinet views", async ({ browser }, info) => {
  test.setTimeout(480_000);
  const db = await cabinetDatabase();
  const contexts: BrowserContext[] = [];
  const pageErrors: string[] = [];
  const observedPages: Array<{ label: string; page: Page; identity: UserIdentity; scope: "partner" | "admin" }> = [];
  const responseDiagnostics: unknown[] = [];
  const responseReads: Promise<unknown>[] = [];
  function observe(page: Page, label: string) {
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("response", response => {
      const url = new URL(response.url());
      if (!/^\/api\/(?:admin\/)?fransize\/cabinet$/.test(url.pathname)) return;
      responseReads.push(response.json().then((value: { ok?: boolean; code?: string; error?: string; snapshot?: Snapshot }) => {
        const state = value.snapshot;
        responseDiagnostics.push({
          page: label, endpoint: url.pathname + url.search, method: response.request().method(),
          status: response.status(), ok: value.ok, code: value.code, error: value.error,
          profile: state?.profile ? { status: state.profile.status, ibanRedacted: state.profile.ibanRedacted } : null,
          permissions: state ? {
            canReserve: state.permissions.canReserve, canReadFinancials: state.permissions.canReadFinancials,
            canAdminister: state.permissions.canAdminister,
          } : null,
          settings: state?.settings ? { enabled: state.settings.enabled, catalogEnabled: state.settings.catalogEnabled } : null,
          lockers: Array.isArray(state?.lockers) ? state.lockers.map(row => ({
            id: row.id, name: row.name, active: row.active, forSale: row.forSale,
            openingBalanceVerified: row.openingBalanceVerified, status: row.status,
          })) : [],
        });
      }).catch(() => {
        responseDiagnostics.push({ page: label, endpoint: url.pathname + url.search, status: response.status(), error: "Non-JSON or unavailable synthetic response" });
      }));
    });
  }
  let adapter: ReturnType<typeof createCabinetHttpAdapter> | undefined;
  try {
    await enableCabinet(db);
    const locker = await createLocker(db, {
      name: lockerName, pricePerPercentCents: "10000", shareTotalBps: 1000, minShareBps: 100,
      palletPlaces: 0, palletPriceCents: "0", extras: [],
    });
    adapter = createCabinetHttpAdapter(db);
    const aliceContext = boundedContext(await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: "block" }));
    const adminContext = boundedContext(await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: "block" }));
    contexts.push(aliceContext, adminContext);
    const alice = await aliceContext.newPage(), admin = await adminContext.newPage();
    observedPages.push({ label: "alice", page: alice, identity: "alice", scope: "partner" },
      { label: "admin", page: admin, identity: "admin", scope: "admin" });
    observe(alice, "alice");
    observe(admin, "admin");
    await adapter.installPage(alice, { appOrigin: base, identity: "alice" });
    await adapter.installPage(admin, { appOrigin: base, identity: "admin" });

    await test.step("partner submits actual profile, consent and synthetic valid IBAN through UI", async () => {
      console.info("[native-ui] partner profile");
      await go(alice, `${partnerBase}/profils`);
      await expect(alice.getByRole("heading", { name: "Partnera profils", exact: true })).toBeVisible();
      const form = alice.locator('form:has(input[name="fullName"])');
      await fill(form, {
        fullName: legalName, phone: "+37120000000", city: "Sintētiska pilsēta", partnerType: "person",
        address: "Sintētiska adrese 1", iban, consent: true,
      });
      const saved = await submit(alice, form, "profile.save", "Saglabāt profilu");
      expect(saved.snapshot.profile).toMatchObject({ fullName: legalName, status: "pending", bankRevision: 1 });
      expect(saved.snapshot.permissions.canReadFinancials).toBe(false);
    });
    await test.step("partner reserves an actual catalog share while pending", async () => {
      console.info("[native-ui] partner reservation");
      await go(alice, `${partnerBase}/dalas`);
      const card = alice.locator("article").filter({ has: alice.getByRole("heading", { name: lockerName, exact: true }) });
      await expect(card).toBeVisible();
      const form = card.locator("form");
      await fill(form, { sharePercent: "1", note: "Synthetic UI reservation, no real transaction" });
      const saved = await submit(alice, form, "reservation.create", "Rezervēt");
      expect(saved.snapshot.reservations).toHaveLength(1);
      expect(saved.snapshot.reservations[0]).toMatchObject({ lockerId: locker.id, netCents: "10000", vatCents: "2100", grossCents: "12100" });
    });
    let state = await snapshot(db), profile = state.profiles[0], reservation = state.reservations[0];
    expect(profile).toBeTruthy();
    expect(reservation).toBeTruthy();

    await test.step("admin reviews ID/NDA and verifies the actual bank revision through UI", async () => {
      console.info("[native-ui] admin identity and bank review");
      await go(admin, `${adminBase}/partneri`);
      await admin.getByLabel("Partneris", { exact: true }).selectOption(profile.id);
      let form = commandForm(admin, "partner.review");
      await fill(form, { status: "approved", idVerified: true, idMethod: "Synthetic UI identity review", ndaSignedOn: "2024-01-01", reason });
      await submit(admin, form, "partner.review", "Saglabāt pārskatīšanu");
      await openDisclosure(admin, "Bankas rekvizītu versijas pārbaude");
      form = commandForm(admin, "partner.bank.verify");
      await fill(form, { reason });
      await submit(admin, form, "partner.bank.verify", "Apstiprināt šo bankas versiju");
      profile = (await snapshot(db)).profiles.find(row => row.id === profile.id)!;
      expect(profile).toMatchObject({ status: "approved", idVerified: true, ndaSignedOn: "2024-01-01", bankVerifiedRevision: profile.bankRevision });
    });
    await test.step("admin registers external contract/invoice and actual partial/final bank entries through UI", async () => {
      console.info("[native-ui] admin contract, invoice and bank entries");
      await go(admin, `${adminBase}/rezervacijas`);
      await admin.getByLabel("Rezervācija", { exact: true }).selectOption(reservation.id);
      await openDisclosure(admin, "Līguma reģistrēšana");
      let form = commandForm(admin, "reservation.contract");
      await fill(form, { contractNo, contractOn: "2024-01-01", startOn: "2024-01-01", endOn: "2024-06-30", reason });
      await submit(admin, form, "reservation.contract", "Reģistrēt līgumu");
      await openDisclosure(admin, "Ārējā rēķina reģistrēšana");
      form = commandForm(admin, "reservation.invoice");
      await fill(form, { invoiceNo, invoiceOn: "2024-01-01", dueOn: "2024-01-15", reason });
      await submit(admin, form, "reservation.invoice", "Reģistrēt rēķinu");
      await openDisclosure(admin, "Saņemts maksājums / negatīva korekcija");
      form = commandForm(admin, "reservation.payment");
      await fill(form, { amountCents: "10.00", paidOn: "2024-01-10", reference: "SYNTHETIC-UI-PARTIAL", reason });
      await submit(admin, form, "reservation.payment", "Reģistrēt bankas maksājumu");
      reservation = (await snapshot(db)).reservations.find(row => row.id === reservation.id)!;
      expect(reservation.receivedCents).toBe("1000");
      await openDisclosure(admin, "Saņemts maksājums / negatīva korekcija");
      form = commandForm(admin, "reservation.payment");
      await fill(form, {
        amountCents: decimal((BigInt(reservation.grossCents) - BigInt(reservation.receivedCents)).toString()),
        paidOn: "2024-01-11", reference: "SYNTHETIC-UI-FINAL", reason,
      });
      await submit(admin, form, "reservation.payment", "Reģistrēt bankas maksājumu");
      state = await snapshot(db);
      expect(state.reservations.find(row => row.id === reservation.id)?.status).toBe("paid");
      expect(state.shares.filter(row => row.reservationId === reservation.id)).toHaveLength(1);
      expect(state.payments.filter(row => row.reservationId === reservation.id)).toHaveLength(2);
    });
    await test.step("admin saves all six completed 2024H1 months with explicit zero components through UI", async () => {
      console.info("[native-ui] admin completed monthly entries");
      await go(admin, `${adminBase}/menesi`);
      const panel = admin.locator("section").filter({ has: admin.getByRole("heading", { name: "Mēneša faktiskie neto dati", exact: true }) });
      await panel.getByLabel("Pakomāts", { exact: true }).selectOption(locker.id);
      for (let month = 1; month <= 6; month++) {
        console.info(`[native-ui] monthly entry ${month}/6`);
        const key = `2024-${String(month).padStart(2, "0")}`;
        await panel.getByLabel("Mēnesis", { exact: true }).fill(key);
        const form = commandForm(admin, "monthly.save");
        await fill(form, {
          complete: true, dataUntil: `${key}-${new Date(Date.UTC(2024, month, 0)).getUTCDate()}`,
          parcels: "100", parcelRevenueCents: "1000.00", palletsRented: "0",
          palletPriceCents: "0.00", otherRevenueCents: "0.00", reason: `${reason} ${key}`,
        });
        const saved = await submit(admin, form, "monthly.save", "Saglabāt visu mēnesi atomiski");
        expect(saved.snapshot.months.find(row => row.month === key)).toMatchObject({ complete: true, totalRevenueCents: "100000", storageRevenueCents: "0", extrasRevenueCents: "0", otherRevenueCents: "0" });
      }
    });
    let paid: Payout | undefined;
    await test.step("admin generates, approves and manually records the closed-period payout through UI", async () => {
      console.info("[native-ui] admin payout generation, approval and manual settlement");
      await go(admin, `${adminBase}/izmaksas`);
      let form = commandForm(admin, "payout.generate");
      await fill(form, { year: "2024", half: "1", reason });
      const generated = await submit(admin, form, "payout.generate", "Aprēķināt pusgadu / korekciju");
      const payout = generated.snapshot.payouts.find(row => row.partnerId === profile.id)!;
      expect(payout).toMatchObject({ amountCents: "6000", status: "draft" });
      await admin.getByLabel("Izmaksa", { exact: true }).selectOption(payout.id);
      await openDisclosure(admin, "Pārskatīt un apstiprināt bankas momentuzņēmumu");
      form = commandForm(admin, "payout.approve");
      await fill(form, { reason });
      await submit(admin, form, "payout.approve", "Apstiprināt izmaksas dokumentu");
      await openDisclosure(admin, "Manuāli atzīmēt ārēji veiktu izmaksu");
      form = commandForm(admin, "payout.paid");
      await fill(form, { paidOn: "2024-07-15", reference: payoutReference, partnerInvoiceNo: "SYNTHETIC-UI-PAYOUT-DOC", reason });
      const saved = await submit(admin, form, "payout.paid", "Atzīmēt kā izmaksātu");
      paid = saved.snapshot.payouts.find(row => row.id === payout.id)!;
      expect(paid).toMatchObject({ status: "paid", amountCents: "6000", grossCents: "6000" });
      await expect(admin.getByText(/Izmaksāts dokuments ir nemaināms/)).toBeVisible();
    });
    await test.step("partner sees own immutable payout/earnings and downloads actual safe UTF-8 CSV", async () => {
      console.info("[native-ui] partner payout, CSV and ownership isolation");
      await go(alice, `${partnerBase}/izmaksas`);
      await expect(alice.getByText(/Izmaksāts, nemaināms momentuzņēmums/)).toBeVisible();
      await expect(alice.getByText(payoutReference, { exact: true })).toBeVisible();
      const csv = await downloadedCsv(alice, alice.getByRole("button", { name: "Eksportēt izmaksu CSV", exact: true }), info, "izipizi-payouts.csv");
      expect(csv).toContain("Saņēmējs");
      expect(csv).not.toContain(iban);
      await go(alice, partnerBase);
      await expect(alice.getByRole("region", { name: "Mēneša ieņēmumi", exact: true }).locator("tbody tr")).toHaveCount(6);
      const bobContext = boundedContext(await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" }));
      contexts.push(bobContext);
      const bob = await bobContext.newPage();
      observedPages.push({ label: "bob", page: bob, identity: "bob", scope: "partner" });
      observe(bob, "bob");
      await adapter!.installPage(bob, { appOrigin: base, identity: "bob" });
      await go(bob, `${partnerBase}/izmaksas`);
      await expect(bob.getByText(/Privātie finanšu dati vēl nav pieejami/)).toBeVisible();
      for (const secret of [legalName, iban, payoutReference, contractNo]) expect(await bob.locator("body").innerText()).not.toContain(secret);
    });
    await test.step("every partner/admin navigation view is keyboard reachable without document overflow at all three widths", async () => {
      console.info("[native-ui] responsive navigation and keyboard checks");
      await responsiveNavigation(alice, "partner", partnerViews, info);
      await responsiveNavigation(admin, "admin", adminViews, info);
      expect((await snapshot(db)).payouts.find(row => row.id === paid!.id)).toEqual(paid);
      expect(pageErrors).toEqual([]);
    });
  } catch (error) {
    await Promise.allSettled(responseReads);
    const financialGets: unknown[] = [];
    await info.attach("failure-adapter-calls", {
      body: Buffer.from(JSON.stringify(adapter?.calls.map(call => ({
        kind: call.kind, path: call.path, identity: call.identity,
        authHeaderPresent: call.authHeaderPresent, fixtureIdentityMatched: call.fixtureIdentityMatched,
      })) ?? [])), contentType: "application/json",
    });
    await info.attach("failure-financial-responses", {
      body: Buffer.from(JSON.stringify(responseDiagnostics)), contentType: "application/json",
    });
    for (const { label, page, identity, scope } of observedPages) {
      if (!page.isClosed()) {
        const path = info.outputPath(`failure-${label}.png`);
        await page.screenshot({ path, animations: "disabled" }).then(
          () => info.attach(`failure-${label}-screenshot`, { path, contentType: "image/png" }),
        ).catch(() => undefined);
        const body = await page.locator("body").innerText({ timeout: 3000 }).catch(() => "DOM body unavailable");
        const bodyPath = info.outputPath(`failure-${label}-body.txt`);
        writeFileSync(bodyPath, body, "utf8");
        await info.attach(`failure-${label}-body-file`, { path: bodyPath, contentType: "text/plain" });
        await info.attach(`failure-${label}-body`, { body: Buffer.from(body), contentType: "text/plain" });
      }
      if (adapter) {
        const endpoint = `/api/${scope === "admin" ? "admin/" : ""}fransize/cabinet?view=overview`;
        try {
          const response = await adapter.dispatch(new Request(`${base}${endpoint}`, {
            headers: { Authorization: `Bearer ${adapter.token(identity)}` },
          }));
          const value = await response.json() as { ok?: boolean; code?: string; error?: string };
          financialGets.push({ page: label, endpoint, status: response.status, ok: value.ok, code: value.code, error: value.error });
          // Deliberately omit headers, tokens, sessions and private snapshot payloads.
          await info.attach(`failure-${label}-financial-get`, {
            body: Buffer.from(JSON.stringify({ endpoint, status: response.status, ok: value.ok, code: value.code, error: value.error })),
            contentType: "application/json",
          });
        } catch {
          financialGets.push({ page: label, endpoint, error: "Synthetic handler diagnostic unavailable" });
          await info.attach(`failure-${label}-financial-get`, {
            body: Buffer.from(JSON.stringify({ endpoint, error: "Synthetic handler diagnostic unavailable" })),
            contentType: "application/json",
          });
        }
      }
    }
    const diagnosticPath = info.outputPath("failure-financial.json");
    writeFileSync(diagnosticPath, JSON.stringify({
      locations: observedPages.map(({ label, page }) => {
        const url = new URL(page.url());
        url.hash = "";
        for (const key of [...url.searchParams.keys()]) {
          if (!["view", "month", "year", "half", "entityId", "search"].includes(key)) url.searchParams.delete(key);
        }
        return { page: label, url: url.toString(), closed: page.isClosed() };
      }),
      responses: responseDiagnostics, diagnosticGets: financialGets,
      adapterCalls: adapter?.calls.map(call => ({
        kind: call.kind, path: call.path, identity: call.identity,
        authHeaderPresent: call.authHeaderPresent, fixtureIdentityMatched: call.fixtureIdentityMatched,
      })) ?? [],
    }, null, 2), "utf8");
    await info.attach("failure-financial-file", { path: diagnosticPath, contentType: "application/json" });
    throw error;
  } finally {
    for (const context of contexts) await context.close();
    await adapter?.restore();
    await db.close();
  }
});

test("unauthenticated actual SSR and RSC never embed synthetic private data and always return private headers", async ({ playwright }) => {
  test.setTimeout(120_000);
  // APIRequestContext uses its own HTTP transport, not the adapter's global fetch.
  const request = await playwright.request.newContext({ baseURL: base });
  try {
    const routes = [...partnerViews, ...adminViews].map(([, path]) => path);
    for (const path of routes) {
      console.info(`[native-ui] private SSR/RSC ${path}`);
      for (const rsc of [false, true]) {
        const response = await request.get(path, { headers: rsc ? { RSC: "1", "Next-Router-Prefetch": "1" } : {} });
        expect(response.status(), `${path} ${rsc ? "RSC" : "HTML"}`).toBe(200);
        const headers = response.headers(), body = await response.text();
        expect(headers["cache-control"], path).toContain("no-store");
        expect(headers["x-robots-tag"], path).toContain("noindex");
        expect(headers["referrer-policy"], path).toBe("no-referrer");
        for (const privateValue of [legalName, "alice@cabinet.invalid", "admin@cabinet.invalid", iban, contractNo, invoiceNo, payoutReference]) {
          expect(body, `${path} leaked ${privateValue}`).not.toContain(privateValue);
        }
      }
    }
  } finally { await request.dispose(); }
});
