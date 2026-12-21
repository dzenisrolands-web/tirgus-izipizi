import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GET } from "../../app/api/admin/statistics/route";
import { StatisticsView } from "../../app/admin/statistika/statistics-view";
import { isStatisticsSnapshot, type AdminStatisticsSnapshot } from "../../lib/admin-statistics-contract";
import { commissionSnapshot } from "../../lib/commission";

const base = "https://example.invalid";
const canary = "PRIVATE_STATISTICS_FIXTURE";
type Options = {
  appMetadata?: Record<string, unknown>;
  userMetadata?: Record<string, unknown>;
  authStatus?: number;
  failedTable?: string;
  malformedRows?: boolean;
  missingCount?: boolean;
};
function request(auth?: string) {
  return new Request(`${base}/api/admin/statistics`, {
    headers: auth === undefined ? {} : { authorization: auth },
  });
}
async function backend(options: Options, run: (calls: { auth: number; reads: string[] }) => Promise<void>) {
  const original = globalThis.fetch;
  const calls = { auth: 0, reads: [] as string[] };
  let authVerified = false;
  const date = new Date().toISOString();
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== base) throw new Error("External services forbidden");
    expect(["GET", "HEAD"]).toContain(init?.method ?? "GET");
    if (url.pathname === "/auth/v1/user") {
      calls.auth++;
      if (options.authStatus) return Response.json({ message: canary }, { status: options.authStatus });
      const app = options.appMetadata ?? { is_super_admin: true };
      authVerified = app.is_super_admin === true;
      return Response.json({ id: "fixture-user", app_metadata: app, user_metadata: options.userMetadata ?? {} });
    }
    expect(authVerified, "No private reads before verified admin authorization").toBe(true);
    const table = url.pathname.split("/").pop()!;
    calls.reads.push(table);
    if (table === options.failedTable) return Response.json({ message: canary, code: "XX000" }, { status: 500 });
    if ((init?.method ?? "GET") === "HEAD") {
      return new Response(null, { headers: options.missingCount ? {} : { "Content-Range": "*/2" } });
    }
    if (table === "orders") {
      if (options.malformedRows) return Response.json({ invalid: canary });
      if (url.searchParams.get("select") === "status") return Response.json([{ status: "paid" }], {
        headers: { "Content-Range": "0-0/1" },
      });
      return Response.json([{
        id: "fixture-order", status: "paid", payment_status: "paid", total_cents: 2300,
        paid_at: date, created_at: date, delivery_type: "locker", delivery_info: {},
        items: [{ id: "fixture-listing", title: "Fixture product", price: 10, quantity: 2,
          seller_id: "fixture-seller", ...commissionSnapshot(10, 2, 5) }],
      }]);
    }
    if (table === "sellers") return Response.json([{
      id: "fixture-seller", name: "Fixture producer", farm_name: null, delivery_mode: "courier",
    }]);
    if (table === "listings") return Response.json(url.searchParams.has("freshness_date") ? [] : [{
      id: "fixture-listing", title: "Fixture product", status: "active", seller_id: "fixture-seller", freshness_date: null,
    }]);
    if (table === "email_subscribers") return Response.json([{
      id: "fixture-subscription", email: `${canary}@example.invalid`, source: "fixture",
      mailerlite_synced: false, subscribed_at: date,
    }]);
    if (table === "invoices") return Response.json([{
      seller_id: "fixture-seller", seller_legal_name: "Fixture producer", period_start: "2026-12-01",
      total_gross_cents: 2000, total_commission_cents: 286, commission_vat_cents: 60,
      total_net_cents: 1304, status: "draft",
    }]);
    if (["delivery_lookups", "page_views", "promo_codes", "promo_redemptions"].includes(table)) return Response.json([]);
    throw new Error("Unexpected fixture dataset");
  };
  try { await run(calls); } finally { globalThis.fetch = original; }
}
function privateResponse(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toBe("Authorization");
}

for (const auth of [undefined, "", "Basic fixture", "Bearer", "Bearer fixture extra"]) {
  test(`statistics refuses absent/malformed credentials ${String(auth)}`, async () => {
    await backend({}, async calls => {
      const response = await GET(request(auth));
      expect(response.status).toBe(401);
      privateResponse(response);
      expect(await response.text()).not.toContain(canary);
      expect(calls).toEqual({ auth: 0, reads: [] });
    });
  });
}
test("statistics ignores cookies and URL role claims without a Bearer credential", async () => {
  await backend({}, async calls => {
    const response = await GET(new Request(`${base}/api/admin/statistics?is_super_admin=true`, {
      headers: { cookie: "sb-access-token=fixture" },
    }));
    expect(response.status).toBe(401);
    expect(calls).toEqual({ auth: 0, reads: [] });
  });
});
test("an authorized result is never reused for the next anonymous request", async () => {
  await backend({}, async calls => {
    expect((await GET(request("Bearer fixture"))).status).toBe(200);
    const reads = calls.reads.length;
    const response = await GET(request());
    expect(response.status).toBe(401);
    privateResponse(response);
    expect(await response.text()).not.toContain(canary);
    expect(calls.reads).toHaveLength(reads);
  });
});
test("invalid tokens never trigger private table reads", async () => {
  await backend({ authStatus: 401 }, async calls => {
    const response = await GET(request("Bearer invalid-fixture"));
    expect(response.status).toBe(401);
    privateResponse(response);
    expect(await response.text()).not.toContain(canary);
    expect(calls.auth).toBe(1);
    expect(calls.reads).toEqual([]);
  });
});
for (const appMetadata of [{}, { is_super_admin: false }, { is_super_admin: "true" }, { role: "admin" }]) {
  test(`only verified boolean app metadata authorizes statistics: ${JSON.stringify(appMetadata)}`, async () => {
    await backend({ appMetadata, userMetadata: { is_super_admin: true, role: "admin" } }, async calls => {
      const response = await GET(request("Bearer fixture"));
      expect(response.status).toBe(403);
      privateResponse(response);
      expect(await response.text()).not.toContain(canary);
      expect(calls.reads).toEqual([]);
    });
  });
}
test("verified admins receive private uncached snapshots after authorization", async () => {
  await backend({}, async calls => {
    const response = await GET(request("Bearer fixture"));
    expect(response.status).toBe(200);
    privateResponse(response);
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(isStatisticsSnapshot(payload.snapshot)).toBe(true);
    expect(JSON.stringify(payload.snapshot)).toContain(canary);
    expect(calls.auth).toBe(1);
    expect(calls.reads).toHaveLength(14);
    expect(payload.snapshot.datasets.pwaShownRes.count).toBe(2);
  });
});
for (const failedTable of ["orders", "invoices", "email_subscribers", "pwa_events"]) {
  test(`failed ${failedTable} read is not serialized as an empty successful dashboard`, async () => {
    await backend({ failedTable }, async () => {
      const response = await GET(request("Bearer fixture"));
      expect(response.status).toBe(503);
      privateResponse(response);
      const text = await response.text();
      expect(text).not.toContain(canary);
      expect(text).not.toContain("snapshot");
    });
  });
}
for (const options of [{ malformedRows: true }, { missingCount: true }]) {
  test(`invalid dataset shapes/counts fail closed: ${JSON.stringify(options)}`, async () => {
    await backend(options, async () => {
      const response = await GET(request("Bearer fixture"));
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain(canary);
    });
  });
}
test("statistics client entry cannot serialize a server-loaded private snapshot", () => {
  const page = readFileSync(resolve(__dirname, "../../app/admin/statistika/page.tsx"), "utf8");
  expect(page.trimStart()).toMatch(/^"use client";/);
  expect(page).not.toContain("createServerClient");
  expect(page).not.toContain("loadAdminStatistics");
  expect(page).not.toContain(".from(");
  expect(page).toContain('fetch("/api/admin/statistics"');
  expect(page).toContain("Authorization: `Bearer ${token}`");
  expect(page).toContain('event === "SIGNED_OUT"');
  expect(page).toContain("setSnapshot(null)");
});
test("authenticated view retains financial amounts and renders the server snapshot", async () => {
  await backend({}, async () => {
    const response = await GET(request("Bearer fixture"));
    const { snapshot } = await response.json() as { snapshot: AdminStatisticsSnapshot };
    const html = renderToStaticMarkup(React.createElement(StatisticsView, { snapshot })).replace(/\u00a0/g, " ");
    expect(html).toContain("23,00 €");
    expect(html).toContain("3,46 €");
    expect(html).toContain("3,50 €");
    expect(html).toContain("13,04 €");
    expect(html).toContain(canary);
  });
});
