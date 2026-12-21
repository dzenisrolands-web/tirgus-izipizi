import { test, expect } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { commissionSnapshot } from "../../lib/commission";
import { findMissingInvoices } from "../../lib/invoice/readiness";
import { generateInvoicesForPeriod } from "../../lib/invoice/generate";
import { periodForDate } from "../../lib/invoice/period";
import { SELF_BILLING_VERSION } from "../../lib/legal/self-billing";
import type { HistoricalInvoiceItem } from "../../lib/invoice/historical-lines";
import { listingReference, uuidReference } from "../../lib/invoice/references";

const sellerId = "20000000-0000-4000-8000-000000000001";
const listingId = "40000000-0000-4000-8000-000000000001";
const otherId = "40000000-0000-4000-8000-000000000002";
const zeroVatId = "40000000-0000-4000-8000-000000000003";
const orderId = "30000000-0000-4000-8000-000000000001";
const invoiceId = "50000000-0000-4000-8000-000000000001";
const now = new Date("2026-12-17T12:00:00Z");
const period = periodForDate(new Date("2026-12-10T12:00:00Z"));
const item = (): HistoricalInvoiceItem & { title: string } => ({
  id: listingId, seller_id: sellerId, title: "Fixture", price: 10, quantity: 1, vat_rate: 5,
});
test("a malformed legacy position cannot be dropped to issue a partial invoice", async () => {
  await blocked([item(), null as unknown as ReturnType<typeof item>]);
});
test("boolean legacy prices are not silently coerced into money", async () => {
  await blocked([{ ...item(), price: true as unknown as number }]);
});
let sql: PGlite;
test.beforeAll(async () => {
  sql = new PGlite();
  await sql.exec(`CREATE TABLE listings(id uuid PRIMARY KEY,vat_rate integer);
    CREATE TABLE sellers(id uuid PRIMARY KEY,user_id uuid,name text,legal_name text,bank_iban text,
      self_billing_agreed boolean,self_billing_agreement_version text,delivery_mode text);
    INSERT INTO listings VALUES('${listingId}',5),('${zeroVatId}',0);
    INSERT INTO sellers VALUES('${sellerId}','10000000-0000-4000-8000-000000000001',
      'Fixture','Fixture Ltd','nonfunctional-fixture',true,'${SELF_BILLING_VERSION}','locker');`);
});
test.afterAll(async () => { await sql.close(); });

async function scenario(items: ReturnType<typeof item>[], run: (fixture: {
  db: ReturnType<typeof createClient>; invoices: Record<string, unknown>[]; lines: Record<string, unknown>[];
  counts: { numbering: number; invalidUuid: number; lookups: number };
}) => Promise<void>) {
  const original = globalThis.fetch;
  const invoices: Record<string, unknown>[] = [], lines: Record<string, unknown>[] = [];
  const counts = { numbering: 0, invalidUuid: 0, lookups: 0 };
  const before = JSON.stringify(items);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    expect(url.origin).toBe("https://example.invalid");
    const table = url.pathname.split("/").pop()!;
    if (table === "invoice_review_periods") return Response.json([]);
    if (table === "invoice_review_snapshot") {
      const sellers = await sql.query("SELECT * FROM sellers");
      const listings = await sql.query("SELECT * FROM listings");
      return Response.json({
        sourceVersion: "fixture-source", revision: 0, edits: [], holds: [], audit: [],
        source: { orders: [{ id: orderId, order_number: "TRG-FIXTURE", paid_at: "2026-12-10T12:00:00Z", items }],
          sellers: sellers.rows, listings: listings.rows, invoices: [] },
      });
    }
    if (table === "invoice_review_mutate") {
      const body = JSON.parse(String(init?.body));
      await sql.query("SELECT $1::uuid", [body.p_invoice.seller_id]);
      counts.numbering++;
      invoices.push(body.p_invoice);
      lines.push(...body.p_lines);
      return Response.json({ invoiceId, invoiceNumber: "FIXTURE-0001" });
    }
    if (table === "orders") {
      if (Number(url.searchParams.get("offset") ?? 0) > 0) return Response.json([]);
      return Response.json([{ id: orderId, order_number: "TRG-FIXTURE", paid_at: "2026-12-10T12:00:00Z",
        seller_ids: [sellerId], items }]);
    }
    if (table === "listings" || table === "sellers") {
      counts.lookups++;
      const filter = url.searchParams.get("id")!;
      expect(filter).toMatch(/^in\.\(/);
      const ids = filter.slice(4, -1).split(",").map(value => value.replace(/^"|"$/g, ""));
      try {
        // Actual PostgreSQL UUID casts, not a mock that silently accepts cart keys.
        const result = await sql.query(`SELECT * FROM ${table} WHERE id=ANY($1::uuid[])`, [ids]);
        return Response.json(result.rows);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "22P02") counts.invalidUuid++;
        return Response.json({ code, message: "Synthetic UUID fixture rejected the lookup" }, { status: 400 });
      }
    }
    if (table === "invoices") {
      if ((init?.method ?? "GET") === "POST") {
        const body = JSON.parse(String(init?.body));
        await sql.query("SELECT $1::uuid", [body.seller_id]);
        invoices.push(body);
        return Response.json({ id: invoiceId, invoice_number: body.invoice_number });
      }
      return Response.json([]);
    }
    if (table === "invoice_lines") {
      lines.push(...JSON.parse(String(init?.body)));
      return Response.json(null);
    }
    if (table === "next_invoice_number") { counts.numbering++; return Response.json("FIXTURE-0001"); }
    if (table === "push_subscriptions") return Response.json([]);
    throw new Error("Unexpected offline finance request");
  };
  try {
    await run({ db: createClient("https://example.invalid", "nonfunctional-fixture"), invoices, lines, counts });
    expect(counts.invalidUuid).toBe(0);
    expect(JSON.stringify(items)).toBe(before);
  } finally { globalThis.fetch = original; }
}
async function blocked(items: ReturnType<typeof item>[]) {
  await scenario(items, async f => {
    const missing = await findMissingInvoices(f.db, now);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every(group => group.blocker !== null)).toBe(true);
    const generated = await generateInvoicesForPeriod(period);
    expect(generated.generated).toEqual([]);
    expect(generated.skipped.length).toBeGreaterThan(0);
    expect(f.invoices).toEqual([]);
    expect(f.lines).toEqual([]);
    expect(f.counts.numbering).toBe(0);
  });
}

test("the SQL fixture really rejects invalid UUID references", async () => {
  await expect(sql.query("SELECT * FROM listings WHERE id=ANY($1::uuid[])", [["legacy-key"]]))
    .rejects.toMatchObject({ code: "22P02" });
});
test("a canonical listing_id resolves a legacy cart key without prefix guessing", async () => {
  await scenario([{ ...item(), id: "old-cart-key", listing_id: listingId, vat_rate: undefined }], async f => {
    expect((await findMissingInvoices(f.db, now))[0]).toMatchObject({ commissionCents: 173, blocker: null });
    expect((await generateInvoicesForPeriod(period)).generated).toHaveLength(1);
    expect(f.lines[0]).toMatchObject({ vat_rate: 5, commission_cents: 173 });
  });
});
test("known stored VAT does not require a legacy cart key to be a listing UUID", async () => {
  await scenario([{ ...item(), id: "old-cart-key" }], async f => {
    expect((await findMissingInvoices(f.db, now))[0].blocker).toBeNull();
    expect((await generateInvoicesForPeriod(period)).generated).toHaveLength(1);
  });
});
test("a known zero VAT rate is retained and never replaced with a default", async () => {
  await scenario([{ ...item(), id: zeroVatId, vat_rate: undefined }], async f => {
    expect((await findMissingInvoices(f.db, now))[0]).toMatchObject({ commissionCents: 182, blocker: null });
    expect((await generateInvoicesForPeriod(period)).generated).toHaveLength(1);
    expect(f.lines[0]).toMatchObject({ vat_rate: 0, commission_cents: 182 });
  });
});
test("unresolvable legacy VAT is manual review, not a guessed 21% invoice", async () => {
  await scenario([{ ...item(), id: "old-cart-key", vat_rate: undefined }], async f => {
    const missing = await findMissingInvoices(f.db, now);
    expect(missing[0]).toMatchObject({ grossCents: null, commissionCents: null, netCents: null });
    expect(missing[0].blocker).toContain("PVN");
    expect((await generateInvoicesForPeriod(period)).generated).toEqual([]);
    expect(f.counts.numbering).toBe(0);
  });
});
for (const changes of [
  { seller_id: "legacy-seller" }, { seller_id: null }, { seller_id: otherId },
  { id: otherId, vat_rate: undefined }, { vat_rate: 99 }, { quantity: 0 },
]) {
  test(`unsafe historical line blocks billing: ${JSON.stringify(changes)}`, async () => {
    await blocked([{ ...item(), ...changes }]);
  });
}
test("one unresolved VAT line blocks its entire seller period, not just that line", async () => {
  await blocked([item(), { ...item(), id: "old-cart-key", vat_rate: undefined }]);
});
test("an unallocated seller line prevents partial invoices for the same order", async () => {
  await blocked([item(), { ...item(), seller_id: "unknown-seller" }]);
});
test("deleted listings do not rewrite complete recorded snapshots", async () => {
  const stored = { ...item(), id: "deleted-key", ...commissionSnapshot(10, 1, 12),
    commission_rate: 10, commission_net_cents: 100, commission_vat_cents: 21, commission_cents: 121, net_cents: 879 };
  await scenario([stored], async f => {
    expect((await findMissingInvoices(f.db, now))[0]).toMatchObject({ commissionCents: 121, netCents: 879, blocker: null });
    await generateInvoicesForPeriod(period);
    expect(f.lines[0]).toMatchObject({ commission_rate: 10, commission_cents: 121, net_cents: 879, vat_rate: 12 });
  });
});
test("inconsistent stored snapshots are blocked rather than recomputed and issued", async () => {
  await blocked([{ ...item(), ...commissionSnapshot(10, 1, 5), net_cents: 1 }]);
});
test("UUID reference parsing does not invent an identity from text prefixes", () => {
  expect(uuidReference("legacy-key")).toBeNull();
  expect(listingReference({ id: `${listingId}-variant` })).toBeNull();
  expect(listingReference({ id: "old-cart", listing_id: listingId })).toBe(listingId);
});
