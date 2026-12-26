import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import Information, { metadata } from "../../app/fransize/page";
import Register from "../../app/register/page";
import LoginPage, * as login from "../../app/fransize/login/page";
import SignupPage, * as signup from "../../app/fransize/registreties/page";
import CabinetPage, * as cabinet from "../../app/fransize/kabinets/page";
import AdminPage, * as admin from "../../app/admin/fransize/page";
import { LoginForm } from "../../components/login-form";
import { franchiseRequest, FranchiseApiError } from "../../components/franchise/shared";
import { safeInternalRedirect } from "../../lib/safe-redirect";
import { FoodTable, FolkPattern } from "../../components/franchise/offer-art";
import { FRANCHISE_ASSETS } from "../../lib/franchise-offer";

const render = (node: ReactNode) => load(renderToStaticMarkup(node));
const source = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");

test("ZIP art is reusable with unique SVG patterns and local supplied assets", () => {
  const $ = render(<><FoodTable /><FolkPattern /><FoodTable /><FolkPattern /></>);
  expect($('div[role="img"] svg')).toHaveLength(16);
  const ids = $("pattern").toArray().map(element => $(element).attr("id"));
  expect(new Set(ids).size).toBe(2);
  for (const path of Object.values(FRANCHISE_ASSETS)) {
    expect(path).toMatch(/^\/images\/franchise\//);
    expect(readFileSync(resolve(__dirname, "../../public" + path)).length).toBeGreaterThan(0);
  }
  expect(source("app/layout.tsx")).not.toContain('<PartnerInvitation placement="home"');
  expect(source("app/page.tsx").match(/<PartnerInvitation placement="home"/g)).toHaveLength(1);
});

test("native offer has ZIP terms, contacts and no fabricated availability or financial reports", async () => {
  const $ = render(await Information({ searchParams: Promise.resolve({ no: "tirgus" }) }));
  expect($("h1").text()).toBe("Pārtikas pakomāta franšīze");
  expect($("h2").text()).toContain("Tu pazīsti savu pilsētu, mēs to savienosim ar vienotu tīklu.");
  expect($("body").text()).not.toContain("Klājam Latvijai");
  expect(metadata.title).toBe("Pārtikas pakomāta franšīze");
  expect($('a[href="/fransize/kabinets?no=tirgus"]').length).toBeGreaterThan(0);
  expect($('a[href="mailto:birojs@izipizi.lv"]')).toHaveLength(1);
  expect($('a[href="tel:+37120031552"]')).toHaveLength(1);
  expect($("input,form")).toHaveLength(0);
  for (const text of ["20 000 €", "no 400 €", "1,65 €", "1,00 €", "40 €", "2027.", "tāpēc tos negarantējam", "precizēsim individuāli"]) expect($("body").text()).toContain(text);
  expect($("body").text()).not.toMatch(/18,25|13,25|Vēl 5 pakomāti/);
  expect($("body").text()).toContain("faktiskie ieņēmumi");
  expect(metadata.alternates?.canonical).toBe("/fransize");
  expect(metadata.openGraph?.url).toBe("https://tirgus.izipizi.lv/fransize");
});

test("all new private pages are dynamic noindex empty shells without user/financial data", () => {
  for (const [Page, route] of [[LoginPage,login],[SignupPage,signup],[CabinetPage,cabinet],[AdminPage,admin]] as const) {
    const $ = render(<Page />);
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.metadata.robots).toMatchObject({ index: false, follow: false });
    expect($("body").text()).toContain("Pārbaudām piekļuvi");
    expect($("input,form")).toHaveLength(0);
    expect($("body").text()).not.toContain("PRIVATE_FRANCHISE");
  }
});

test("buyer/seller chooser links remain unchanged and partner continuation is separate", () => {
  const $ = render(<Register />);
  expect($('a[href="/register/pircejs"]')).toHaveLength(1);
  expect($('a[href="/register/razotajs"]')).toHaveLength(1);
  expect($('a[href="/fransize/registreties"]')).toHaveLength(1);
  expect($("body").text()).toContain("Partnera pieteikums nemaina tavu pircēja vai ražotāja lomu");
});

test("shared login retains accessible fields and configurable local registration without trusting next", () => {
  const router = { push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} } as unknown as AppRouterInstance;
  const $ = render(createElement(AppRouterContext.Provider, { value: router },
    createElement(SearchParamsContext.Provider, { value: new URLSearchParams("next=javascript:alert(1)") },
      <LoginForm destination="/fransize/kabinets" registerHref="/fransize/registreties" />)));
  expect($('label[for="login-email"]')).toHaveLength(1);
  expect($('label[for="login-password"]')).toHaveLength(1);
  expect($('a[href="/fransize/registreties"]')).toHaveLength(1);
  expect(source("components/login-form.tsx")).toContain('safeInternalRedirect(destination ?? searchParams.get("next"))');
  for (const value of ["https://external.invalid", "//external.invalid", "javascript:alert(1)", "/%2fexternal.invalid", "/\\external.invalid"]) {
    expect(safeInternalRedirect(value)).toBe("/");
  }
  expect(safeInternalRedirect("/dashboard/onboarding?from=login")).toBe("/dashboard/onboarding?from=login");
});

test("browser API helper requires real ok status and uses Bearer/no-store only", async () => {
  const original = globalThis.fetch;
  try {
    for (const status of [401,403,409,429,503]) {
      globalThis.fetch = async (_input, init) => {
        expect(init?.cache).toBe("no-store");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer nonfunctional-browser-fixture");
        return Response.json({ ok: false }, { status });
      };
      await expect(franchiseRequest("/api/fransize/application", "nonfunctional-browser-fixture")).rejects.toMatchObject({ status });
    }
    globalThis.fetch = async () => Response.json({ ok: false });
    await expect(franchiseRequest("/api/fransize/application", "nonfunctional-browser-fixture")).rejects.toBeInstanceOf(FranchiseApiError);
    globalThis.fetch = async () => Response.json({ ok: true, state: { application: null, membership: null } });
    expect(await franchiseRequest("/api/fransize/application", "nonfunctional-browser-fixture")).toMatchObject({ ok: true });
  } finally { globalThis.fetch = original; }
});

test("native registration never changes roles or logs out an existing account", () => {
  const text = source("components/franchise/signup.tsx");
  expect(text).not.toMatch(/signOut|role:\s*["']partner|profiles|franchise_partners/);
  expect(text).toContain("if (current.session) return;");
  expect(text).toContain("if (!data.session) setVerification(true)");
  expect(source("components/franchise/cabinet.tsx")).toContain("Pieteikums ir saglabāts. Aktuālais statuss redzams zemāk.");
});
