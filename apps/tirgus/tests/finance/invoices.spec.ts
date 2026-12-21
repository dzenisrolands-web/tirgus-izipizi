import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { commissionSnapshot } from "../../lib/commission";
import { generateInvoicesForPeriod } from "../../lib/invoice/generate";
import { findMissingInvoices } from "../../lib/invoice/readiness";
import { periodForDate } from "../../lib/invoice/period";
import { SELF_BILLING_VERSION } from "../../lib/legal/self-billing";
import { GET as readiness } from "../../app/api/admin/invoice-readiness/route";
import { POST as checkout } from "../../app/api/checkout/create-session/route";
import { checkoutReadFixture, CHECKOUT_LISTING_ID } from "../fixtures/checkout-read";

const base = "https://example.invalid";
const now = new Date("2026-12-17T12:00:00Z");
const period = periodForDate(new Date("2026-12-10T12:00:00Z"));
const listingId = "40000000-0000-4000-8000-000000000001";
const sellerId = "20000000-0000-4000-8000-000000000001";
const orderId = "30000000-0000-4000-8000-000000000001";
const invoiceId = "50000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000001";
const item = () => ({ id: listingId, title: "Product", price: 10, quantity: 1, seller_id: sellerId, vat_rate: 5 });
const order = () => ({
  id: orderId, order_number: "TRG-FIXTURE", paid_at: "2026-12-10T12:00:00Z",
  items: [item(), item()], seller_ids: [sellerId],
});
const seller = () => ({
  id: sellerId, name: "Fixture", user_id: userId, legal_name: "Fixture Ltd",
  bank_iban: "nonfunctional-fixture", self_billing_agreed: true,
  self_billing_agreement_version: SELF_BILLING_VERSION, delivery_mode: "courier",
});
type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;
async function backend(handler: Handler, run: () => Promise<void>) {
  const original = globalThis.fetch;
  const denied: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== base) {
      denied.push(url.origin);
      throw new Error("Only dummy services are allowed");
    }
    return handler(url, init ?? {});
  };
  try { await run(); expect(denied).toEqual([]); } finally { globalThis.fetch = original; }
}
const client = () => createClient(base, "nonfunctional-finance-service");
const dbError = () => Response.json({ code: "XX000", message: "fixture read failed" }, { status: 500 });

function fixture(options: {
  orders?: ReturnType<typeof order>[];
  seller?: Partial<ReturnType<typeof seller>>;
  invoices?: Record<string, unknown>[];
  fail?: string;
} = {}) {
  const invoices: Record<string, unknown>[] = [];
  const lines: Record<string, unknown>[] = [];
  const handler: Handler = (url, init) => {
    const table = url.pathname.split("/").pop();
    if (table === "invoice_review_periods") return Response.json([]);
    if (table === "invoice_review_snapshot") {
      if (options.fail) return dbError();
      return Response.json({
        sourceVersion: "fixture-source", revision: 0, edits: [], holds: [], audit: [],
        source: { orders: options.orders ?? [order()], sellers: [{ ...seller(), ...options.seller }],
          listings: [{ id: listingId, vat_rate: 5 }],
          invoices: (options.invoices ?? []).map(invoice => ({ ...invoice, order_ids: [orderId] })) },
      });
    }
    if (table === "invoice_review_mutate") {
      const body = JSON.parse(String(init.body));
      invoices.push(body.p_invoice);
      lines.push(...body.p_lines);
      return Response.json({ invoiceId, invoiceNumber: "TIR-2026-0001" });
    }
    if (table === options.fail) return dbError();
    const method = init.method ?? "GET";
    if (table === "orders") {
      expect(url.searchParams.get("payment_status")).toBe("eq.paid");
      const start = Number(url.searchParams.get("offset") ?? 0);
      return Response.json((options.orders ?? [order()]).slice(start, start + 1000));
    }
    if (table === "listings") return Response.json([{ id: listingId, vat_rate: 5 }]);
    if (table === "sellers") return Response.json([{ ...seller(), ...options.seller }]);
    if (table === "invoices") {
      if (method === "POST") {
        const body = JSON.parse(String(init.body));
        invoices.push(body);
        return Response.json({ id: invoiceId, invoice_number: body.invoice_number });
      }
      return Response.json(options.invoices ?? []);
    }
    if (table === "invoice_lines") {
      lines.push(...JSON.parse(String(init.body)));
      return Response.json(null);
    }
    if (table === "next_invoice_number") return Response.json("TIR-2026-0001");
    if (table === "push_subscriptions") return Response.json([]);
    throw new Error(`Unexpected dummy request ${url.pathname}`);
  };
  return { handler, invoices, lines };
}

test("readiness and generation agree; courier pickup is charged once for two products", async () => {
  const db = fixture();
  await backend(db.handler, async () => {
    const missing = await findMissingInvoices(client(), now);
    expect(missing).toMatchObject([{
      orderCount: 1, grossCents: 2000, commissionCents: 346, netCents: 1304, blocker: null,
    }]);
    const generated = await generateInvoicesForPeriod(period);
    expect(generated.generated).toHaveLength(1);
    expect(db.invoices[0]).toMatchObject({
      total_gross_cents: 2000, total_commission_cents: 286, commission_vat_cents: 60,
      courier_fee_cents: 350, courier_order_count: 1, total_net_cents: missing[0].netCents,
    });
    expect(db.lines).toHaveLength(2);
    expect(db.lines[0]).toMatchObject({ commission_cents: 173, net_cents: 827, vat_rate: 5 });
  });
});

test("locker mode has no seller pickup deduction", async () => {
  const db = fixture({ seller: { delivery_mode: "locker" } });
  await backend(db.handler, async () => {
    expect((await findMissingInvoices(client(), now))[0].netCents).toBe(1654);
    await generateInvoicesForPeriod(period);
    expect(db.invoices[0]).toMatchObject({ courier_fee_cents: 0, courier_order_count: 0, total_net_cents: 1654 });
  });
});

test("historical checkout amounts survive later listing price/VAT changes", async () => {
  const historical = order();
  historical.items = [{ ...item(), ...commissionSnapshot(10, 1, 12) }];
  const db = fixture({ orders: [historical] });
  await backend(db.handler, async () => {
    await generateInvoicesForPeriod(period);
    expect(db.lines[0]).toMatchObject({ vat_rate: 12, commission_cents: 162, net_cents: 838 });
  });
});

test("legacy VAT fallback matches generation without modifying orders", async () => {
  const legacy = order();
  const withoutVat = { ...item(), vat_rate: undefined };
  legacy.items = [withoutVat] as unknown as typeof legacy.items;
  const db = fixture({ orders: [legacy] });
  await backend(db.handler, async () => {
    expect((await findMissingInvoices(client(), now))[0].commissionCents).toBe(173);
    await generateInvoicesForPeriod(period);
    expect(db.lines[0].commission_cents).toBe(173);
  });
});

for (const existingStatus of ["draft", "sent", "paid", "cancelled"]) {
  test(`existing ${existingStatus} invoice prevents duplicate generation`, async () => {
    const db = fixture({ invoices: [{
      id: invoiceId, invoice_number: "TIR-existing", seller_id: sellerId,
      period_start: "2026-12-01", status: existingStatus,
    }] });
    await backend(db.handler, async () => {
      expect(await findMissingInvoices(client(), now)).toEqual([]);
      expect((await generateInvoicesForPeriod(period)).generated).toEqual([]);
      expect(db.invoices).toEqual([]);
    });
  });
}

for (const [change, text] of [
  [{ self_billing_agreed: false }, "pašizrakstīšanas"],
  [{ self_billing_agreement_version: "outdated" }, "versija"],
  [{ bank_iban: "" }, "IBAN"],
  [{ legal_name: "" }, "juridiskā"],
] as const) {
  test(`readiness explains seller blocker ${Object.keys(change)[0]}`, async () => {
    const db = fixture({ seller: change });
    await backend(db.handler, async () => {
      expect((await findMissingInvoices(client(), now))[0].blocker?.toLowerCase()).toContain(text.toLowerCase());
      expect((await generateInvoicesForPeriod(period)).generated).toEqual([]);
      expect(db.invoices).toEqual([]);
    });
  });
}

test("open-period sales never appear as missing invoices", async () => {
  const db = fixture({ orders: [{ ...order(), paid_at: "2026-12-17T00:00:00Z" }] });
  await backend(db.handler, async () => expect(await findMissingInvoices(client(), now)).toEqual([]));
});

for (const table of ["orders", "invoices", "sellers", "listings"]) {
  test(`a failed ${table} read is not reported as a clean finance result`, async () => {
    const legacy = order();
    delete (legacy.items[0] as Partial<ReturnType<typeof item>>).vat_rate;
    const db = fixture({ fail: table, orders: [legacy] });
    await backend(db.handler, async () => {
      await expect(findMissingInvoices(client(), now)).rejects.toMatchObject(table === "orders" ? { code: "XX000" } : { status: 503 });
      await expect(generateInvoicesForPeriod(period)).rejects.toMatchObject({ status: 503 });
      expect(db.invoices).toEqual([]);
    });
  });
}

test("generator reads beyond the first 1000 paid orders", async () => {
  const orders = Array.from({ length: 1001 }, (_, index) => ({
    ...order(), id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, items: [item()],
  }));
  const db = fixture({ orders });
  await backend(db.handler, async () => {
    await generateInvoicesForPeriod(period);
    expect(db.lines).toHaveLength(1001);
    expect(db.invoices[0].total_gross_cents).toBe(1001000);
  });
});

test("readiness requires verified super-admin metadata", async () => {
  let tableReads = 0;
  await backend(url => {
    if (url.pathname === "/auth/v1/user") return Response.json({
      id: "user", app_metadata: {}, user_metadata: { is_super_admin: true },
    });
    tableReads++;
    throw new Error("No finance read is allowed");
  }, async () => {
    expect((await readiness(new Request(`${base}/api/admin/invoice-readiness`))).status).toBe(401);
    expect((await readiness(new Request(`${base}/api/admin/invoice-readiness`, {
      headers: { authorization: "Bearer dummy" },
    }))).status).toBe(403);
  });
  expect(tableReads).toBe(0);
});

test("readiness endpoint returns private uncached results for a verified super-admin", async () => {
  const db = fixture({ orders: [] });
  await backend((url, init) => url.pathname === "/auth/v1/user"
    ? Response.json({ id: "admin", app_metadata: { is_super_admin: true } }) : db.handler(url, init), async () => {
    const response = await readiness(new Request(`${base}/api/admin/invoice-readiness`, {
      headers: { authorization: "Bearer dummy" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, missing: [] });
  });
});

test("checkout ignores forged client commission and VAT snapshots", async () => {
  let saved: Record<string, unknown> = {};
  await backend((url, init) => {
    if (url.pathname === "/rest/v1/listings") return Response.json([{
      id: CHECKOUT_LISTING_ID, title: "Fixture", price: 9.34, quantity: 20, unit: "gab.",
      seller_id: "22222222-2222-4222-8222-222222222222", status: "active", variants: [],
      category: "Dzērieni", storage_type: "chilled", vat_rate: 5,
    }], { headers: { "Content-Range": "0-0/1" } });
    const read = checkoutReadFixture(url, init);
    if (read) return read;
    if (url.pathname === "/rest/v1/orders" && init.method === "POST") {
      saved = JSON.parse(String(init.body));
      return Response.json({ id: "order", order_number: saved.order_number });
    }
    throw new Error(`Unexpected request ${url.pathname}`);
  }, async () => {
    const response = await checkout(new Request(`${base}/api/checkout/create-session`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        items: [{ id: CHECKOUT_LISTING_ID, quantity: 1, price: 9.34, vat_rate: 0, commission_cents: 0 }],
        totalCents: 1234, deliveryType: "locker", deliveryInfo: { locker_id: "brivibas" },
        contact: { name: "Fixture", email: "fixture@example.invalid", phone: "+37120000000" },
      }),
    }));
    expect(response.status).toBe(200);
    expect((saved.items as Record<string, unknown>[])[0]).toMatchObject(commissionSnapshot(9.34, 1, 5));
    expect(saved.total_cents).toBe(1234);
  });
});
