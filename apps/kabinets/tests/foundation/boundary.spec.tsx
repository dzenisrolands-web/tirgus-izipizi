import "./react-runtime";
import { test, expect } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { cabinetFoundationPreviewEnabled, CABINET_FOUNDATION_NOTICE } from "../../lib/cabinet-preview";
import { formatMoneyCents, formatShareBps } from "../../lib/cabinet-format";
import { getPartnerFoundationFixture, getAdminFoundationFixture } from "../../lib/cabinet-fixtures";
import { FOUNDATION_ADMIN_ROUTES, FOUNDATION_PARTNER_ROUTES } from "../../lib/cabinet-contract";
import { PartnerFoundationPage, AdminFoundationPage, AuthFoundationPage } from "../../components/foundation-page";
import { GET } from "../../app/api/readiness/route";
import { POST } from "../../app/api/commands/route";
import { CabinetShell } from "../../components/cabinet-shell";

const originalPreview = process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW;
const originalFetch = globalThis.fetch;
test.beforeEach(() => {
  delete process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW;
  globalThis.fetch = async () => { throw new Error("Foundation tests forbid network access"); };
});
test.afterEach(() => {
  if (originalPreview === undefined) delete process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW;
  else process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = originalPreview;
  globalThis.fetch = originalFetch;
});

test("foundation is enabled only by an exact server environment opt-in", () => {
  for (const value of [undefined, "", "false", "1", "TRUE", "True"]) {
    if (value === undefined) delete process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW;
    else process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = value;
    expect(cabinetFoundationPreviewEnabled()).toBe(false);
  }
  process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = "true";
  expect(cabinetFoundationPreviewEnabled()).toBe(true);
});

test("default routes remain credential-free prelaunch and admin is not exposed", () => {
  for (const screen of FOUNDATION_PARTNER_ROUTES) {
    const html = renderToStaticMarkup(<PartnerFoundationPage screen={screen.screen} />);
    const $ = load(html);
    expect($("body").text()).toContain("Piekļuve tiek sagatavota");
    expect($("input,form")).toHaveLength(0);
    expect(html).not.toContain("demo-partner-a");
    expect(html).not.toContain("partner-a@example.invalid");
  }
  expect(() => AdminFoundationPage({ screen: "overview" })).toThrow();
  for (const mode of ["login", "register", "password"] as const) {
    expect(load(renderToStaticMarkup(<AuthFoundationPage mode={mode} />))("input,form")).toHaveLength(0);
  }
  expect(CABINET_FOUNDATION_NOTICE).toContain("izdomāti parauga dati");
});

test("neither preview nor default readiness claims auth or real data and commands always refuse", async () => {
  for (const value of ["false", "true"]) {
    process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = value;
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      ready: false, stage: value === "true" ? "foundation-preview" : "prelaunch",
      authenticationEnabled: false, partnerDataConnected: false,
    });
    const command = await POST();
    expect(command.status).toBe(503);
    expect(await command.json()).toMatchObject({ ok: false, code: "CABINET_NOT_ACTIVATED" });
  }
});

test("all declared partner and admin navigation paths have actual route files", () => {
  const routes = [...FOUNDATION_PARTNER_ROUTES, ...FOUNDATION_ADMIN_ROUTES];
  expect(new Set(routes.map(row => row.href)).size).toBe(routes.length);
  for (const row of routes) expect(existsSync(resolve(__dirname, "../../app", "." + row.href, "page.tsx")), row.href).toBe(true);
});

test("synthetic partner snapshots are distinct from admin snapshots and have no invented availability", () => {
  const own = getPartnerFoundationFixture(), admin = getAdminFoundationFixture();
  expect(own.mode).toBe("fixture");
  expect(own.commandsEnabled).toBe(false);
  expect(own.shares.every(row => row.partnerId === own.profile.id)).toBe(true);
  expect(own.reservations.every(row => row.partnerId === own.profile.id)).toBe(true);
  expect(own.payouts.every(row => row.partnerId === own.profile.id)).toBe(true);
  expect(admin.profiles).toHaveLength(2);
  expect(own.lockers.every(row => row.availableShareBps === null && row.inventory === "unverified")).toBe(true);
  expect(own.months.some(row => row.status === "missing" && row.netRevenueCents === null)).toBe(true);
  expect(own.payouts.some(row => row.status === "incomplete" && row.amountCents === null)).toBe(true);
  expect(admin.settings.openingBalancesReconciled).toBe(false);
});

test("each preview route is wired to a labelled shell and explicitly disconnected DTO", () => {
  process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = "true";
  for (const role of ["partner", "admin"] as const) {
    const routes = role === "partner" ? FOUNDATION_PARTNER_ROUTES : FOUNDATION_ADMIN_ROUTES;
    for (const route of routes) {
      const node = role === "partner"
        ? PartnerFoundationPage({ screen: route.screen as (typeof FOUNDATION_PARTNER_ROUTES)[number]["screen"] })
        : AdminFoundationPage({ screen: route.screen as (typeof FOUNDATION_ADMIN_ROUTES)[number]["screen"] });
      expect(node.type).toBe(CabinetShell);
      expect(node.props.role).toBe(role);
      expect(node.props.title).toBe(route.title);
      expect(node.props.children.props.data).toMatchObject({ mode: "fixture", commandsEnabled: false });
    }
  }
});

test("unknown synthetic record IDs do not become arbitrary admin data", () => {
  process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW = "true";
  for (const screen of ["locker", "partner", "reservation"] as const) {
    expect(() => AdminFoundationPage({ screen, entityId: "not-a-record" })).toThrow();
  }
});

test("money and shares format exactly without treating unknown values as zero", () => {
  expect(formatMoneyCents(null)).toBe("Nav datu");
  expect(formatMoneyCents("0")).toBe("0,00\u00a0€");
  expect(formatMoneyCents("-1")).toBe("−0,01\u00a0€");
  expect(formatMoneyCents("900719925474099301")).toBe("9\u00a0007\u00a0199\u00a0254\u00a0740\u00a0993,01\u00a0€");
  expect(formatShareBps(1825)).toBe("18,25\u00a0%");
  expect(formatShareBps(null)).toBe("Nav datu");
  for (const value of ["1.2", "", "NaN", undefined, 0]) expect(() => formatMoneyCents(value as string)).toThrow();
});

test("the current backend adapter has no provider or SQL connection", () => {
  for (const file of ["cabinet-preview.ts", "cabinet-fixtures.ts"]) {
    expect(readFileSync(resolve(__dirname, "../../lib", file), "utf8")).not.toMatch(/@supabase|createClient|service_role|process\.env\.(?:SUPABASE|DATABASE)/);
  }
});
