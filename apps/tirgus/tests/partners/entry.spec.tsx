import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { IziPiziNetworkBar } from "../../components/izipizi-network-bar";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { partnerInvitationHref, PARTNER_LANDING_URL } from "../../lib/partner-invitation";
import { PartnerInvitation } from "../../components/partner-invitation";
import { GET } from "../../../kabinets/app/api/readiness/route";

const root = resolve(__dirname, "../../../..");
test("partner invitations respect explicit disable and never infer an unknown route", () => {
  expect(partnerInvitationHref("/", "home", false)).toBeNull();
  expect(partnerInvitationHref("/catalog", "footer", false)).toBeNull();
  for (const path of [null, "", "//external.invalid", "https://external.invalid", "/%broken"]) {
    expect(partnerInvitationHref(path, "footer", true)).toBeNull();
  }
});
test("the home CTA is home-only and footer links retain campaign attribution without identifiers", () => {
  const home = new URL(partnerInvitationHref("/", "home", true)!);
  const footer = new URL(partnerInvitationHref("/catalog", "footer", true)!);
  expect(home.origin + home.pathname).toBe(PARTNER_LANDING_URL);
  expect(footer.origin + footer.pathname).toBe(PARTNER_LANDING_URL);
  expect([...home.searchParams]).toEqual([["utm_source", "tirgus"], ["utm_medium", "homepage_cta"], ["utm_campaign", "partneri"], ["no", "tirgus"]]);
  expect(footer.searchParams.get("utm_medium")).toBe("footer");
  expect(partnerInvitationHref("/catalog", "home", true)).toBeNull();
});
test("purchase/private/auth/tracking routes suppress both placements even when enabled", () => {
  for (const path of ["/cart", "/cart/success", "/pay", "/pay/return", "/admin", "/admin/fransize",
    "/dashboard", "/dashboard/orders", "/profils", "/pasutijums/token", "/login", "/register",
    "/auth/callback", "/update-password", "/api/admin/invoices", "/admin%2Frekini",
    "/fransize", "/fransize/login", "/fransize/registreties", "/fransize/kabinets"]) {
    for (const placement of ["home", "footer", "header"] as const) expect(partnerInvitationHref(path, placement, true), path).toBeNull();
  }
});
function markup(path: string, placement: "home" | "footer") {
  return renderToStaticMarkup(createElement(PathnameContext.Provider, { value: path },
    createElement(PartnerInvitation, { placement })));
}

test("top-right franchise CTA is a native button link and respects route and operator boundaries", () => {
  const original = process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
  const bar = (path: string) => load(renderToStaticMarkup(createElement(PathnameContext.Provider, { value: path }, createElement(IziPiziNetworkBar))));
  try {
    delete process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
    for (const path of ["/", "/catalog", "/piegade", "/par-mums"]) {
      const $ = bar(path);
      const link = $('[data-partner-invitation="header"]');
      expect(link).toHaveLength(1);
      expect(link.attr("href")).toBe("/fransize?no=tirgus");
      expect(link.text()).toBe("Uzzini par pakomāta franšīzi");
      expect(link.hasClass("rounded-full")).toBe(true);
      expect(link.hasClass("justify-self-end")).toBe(true);
      expect($('a[href="https://www.izipizi.lv/"]')).toHaveLength(1);
    }
    for (const path of ["/cart", "/pay", "/admin", "/dashboard", "/login", "/fransize", "/fransize/kabinets"]) {
      expect(bar(path)('[data-partner-invitation="header"]')).toHaveLength(0);
    }
    process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = "false";
    expect(bar("/")('[data-partner-invitation="header"]')).toHaveLength(0);
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
    else process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = original;
  }
});
test("local franchise invitations are visible by default with explicit disable and private-route boundaries", () => {
  const original = process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
  try {
    delete process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
    expect(markup("/", "home")).toContain('data-partner-invitation="home"');
    expect(markup("/", "footer")).toContain("Kļūsti par pakomāta partneri");
    process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = "false";
    expect(markup("/", "home")).toBe("");
    expect(markup("/", "footer")).toBe("");
    process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = "true";
    expect(markup("/", "home")).toContain('data-partner-invitation="home"');
    expect(markup("/", "footer")).toContain("Kļūsti par pakomāta partneri");
    expect(markup("/admin", "home")).toBe("");
    expect(markup("/cart", "footer")).toBe("");
    expect(markup("/catalog", "home")).toBe("");
    expect(markup("/fransize/kabinets", "footer")).toBe("");
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED;
    else process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = original;
  }
});
test("cabinet readiness reports unimplemented auth/data honestly and does not accept credentials", async () => {
  const response = await GET();
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ ready: false, stage: "prelaunch", authenticationEnabled: false, partnerDataConnected: false });
  const entry = readFileSync(resolve(root, "apps/kabinets/app/entry.tsx"), "utf8");
  expect(entry).not.toMatch(/<form|<input|signInWithPassword|signUp|service_role|SUPABASE_SECRET_KEY/);
});
test("cabinet is a separate current-version workspace with no automatic domain assignment", () => {
  const cabinet = JSON.parse(readFileSync(resolve(root, "apps/kabinets/package.json"), "utf8"));
  const marketplace = JSON.parse(readFileSync(resolve(root, "apps/tirgus/package.json"), "utf8"));
  const hosting = JSON.parse(readFileSync(resolve(root, "apps/kabinets/hosting.json"), "utf8"));
  const vercel = JSON.parse(readFileSync(resolve(root, "apps/kabinets/vercel.json"), "utf8"));
  expect(hosting.domain).toBe("kabinets.izipizi.lv");
  expect(hosting.rootDirectory).toBe("apps/kabinets");
  expect(vercel.framework).toBe("nextjs");
  expect(vercel).not.toHaveProperty("alias");
  expect(cabinet.dependencies.next).toBe(marketplace.dependencies.next);
  expect(cabinet.dependencies.react).toBe(marketplace.dependencies.react);
  expect(Object.keys(cabinet.dependencies)).not.toContain("@supabase/supabase-js");
});
