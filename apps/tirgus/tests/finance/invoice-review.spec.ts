import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import { reviewDatabase, reviewIds as ids, seedReviewOrder, withReviewBackend } from "../fixtures/invoice-review-db";
import { reviewSnapshot, mutateReview, prepareReview, validateReviewEdits, reviewView } from "../../lib/invoice/review";
import { commissionSnapshot } from "../../lib/commission";
import { generateInvoicesForPeriod } from "../../lib/invoice/generate";
import { periodForDate } from "../../lib/invoice/period";
import { GET, POST } from "../../app/api/admin/invoice-reviews/route";
import { findMissingInvoices } from "../../lib/invoice/readiness";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

let db: PGlite;
const period = "2020-01-01";
const item = () => ({ id: ids.listing, seller_id: ids.seller, title: "Fixture product", price: 10, quantity: 1, vat_rate: 5 });
test.beforeEach(async () => { db = await reviewDatabase(); });
test.afterEach(async () => { await db?.close(); });
const input = async (client: Parameters<typeof reviewSnapshot>[0], action: string, extra = {}) => {
  const snapshot = await reviewSnapshot(client, period);
  return { period, revision: snapshot.revision, sourceVersion: snapshot.sourceVersion, action,
    reason: "Verified fixture evidence", sellerId: ids.seller, ...extra };
};
const count = async (table: string) => Number((await db.query<{ n: number }>(`SELECT count(*) n FROM ${table}`)).rows[0].n);

test("readiness uses saved seller mappings and removes approved groups, not raw legacy IDs", async () => {
  await seedReviewOrder(db, [{ ...item(), seller_id: "legacy-seller" }]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "save", {
      edits: [{ key: `${ids.order}:0`, reason: "Evidence", changes: { seller_id: ids.seller } }],
    }));
    expect((await findMissingInvoices(client))[0].sellerId).toBe(ids.seller);
    await mutateReview(client, ids.actor, await input(client, "approve"));
    expect(await findMissingInvoices(client)).toEqual([]);
  });
});
test("a retired rejection stays discoverable and can be explicitly reopened", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "reject"));
    await db.exec("UPDATE orders SET payment_status='refunded'");
    const groups = prepareReview(await reviewSnapshot(client, period)).groups;
    expect(groups).toHaveLength(1);
    expect(groups[0].rejected).toBe(true);
    expect((await findMissingInvoices(client))[0].rejected).toBe(true);
    await mutateReview(client, ids.actor, await input(client, "reopen", { sellerId: groups[0].sellerId }));
    expect(prepareReview(await reviewSnapshot(client, period)).groups).toEqual([]);
  });
});
test("already issued corrections cannot be removed or reassigned to hide unbilled sales", async () => {
  await seedReviewOrder(db, [{ ...item(), seller_id: "legacy" }]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "save", {
      edits: [{ key: `${ids.order}:0`, reason: "Evidence", changes: { seller_id: ids.seller } }],
    }));
    await mutateReview(client, ids.actor, await input(client, "approve"));
    await expect(mutateReview(client, ids.actor, await input(client, "save", { edits: [] }))).rejects.toMatchObject({ status: 400 });
  });
  expect(await count("invoices")).toBe(1);
});
test("missing review migration fails closed instead of reverting to legacy invoice inserts", async () => {
  await db.exec("DROP FUNCTION public.invoice_review_snapshot(date)");
  await withReviewBackend(db, async () => {
    await expect(generateInvoicesForPeriod(periodForDate(new Date(period)))).rejects.toMatchObject({ status: 503 });
  });
  expect(await count("invoices")).toBe(0);
});
test("catalog preflight is SELECT-only and verifies the synthetic installed schema", async () => {
  const sql = readFileSync(resolve(process.cwd(), "../../supabase/deployments/invoice-reviews/preflight.sql"), "utf8");
  const result = await db.query(sql);
  expect(result.rows).toEqual([{ prerequisites_ready: true, issues: [], review_schema_installed: true, atomic_writer_installed: true }]);
});
test("malformed original positions are preserved exactly and never replay corrections onto changed data", async () => {
  await seedReviewOrder(db, [true]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "save", {
      edits: [{ key: `${ids.order}:0`, reason: "Original document", changes: { title: "Recovered title" } }],
    }));
    expect((await reviewSnapshot(client, period)).edits[0].sourceItem).toBe(true);
    await db.exec(`UPDATE orders SET items='[false]'`);
    expect(prepareReview(await reviewSnapshot(client, period)).groups[0].blockers.join(" ")).toContain("mainījusies");
  });
});
test("actual migration installs service-only tables and rejects browser writes and RPC access", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${role}`);
    await expect(db.query("SELECT public.invoice_review_snapshot($1::date)", [period])).rejects.toMatchObject({ code: "42501" });
    await expect(db.exec("INSERT INTO invoice_review_periods VALUES('2020-01-01',1,'[]',now())")).rejects.toMatchObject({ code: "42501" });
    await db.exec("RESET ROLE");
  }
  await db.exec("SET ROLE service_role");
  for (const statement of ["UPDATE invoice_review_audit SET reason='changed'",
    "DELETE FROM invoice_review_audit", "TRUNCATE invoice_review_audit"]) {
    await expect(db.exec(statement)).rejects.toMatchObject({ code: "42501" });
  }
  await db.exec("RESET ROLE");
});
test("Supabase default grants are reset to the intended table and sequence permissions", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const table of ["invoice_review_periods", "invoice_review_holds", "invoice_review_audit"]) {
      const { rows } = await db.query(`SELECT
        has_table_privilege($1,$2,'SELECT') can_read,
        has_table_privilege($1,$2,'INSERT') can_insert,
        has_table_privilege($1,$2,'UPDATE') can_update,
        has_table_privilege($1,$2,'DELETE') can_delete,
        has_table_privilege($1,$2,'TRUNCATE') can_truncate`, [role, `public.${table}`]);
      expect(rows[0]).toEqual({
        can_read: role === "service_role", can_insert: role === "service_role",
        can_update: role === "service_role" && table !== "invoice_review_audit",
        can_delete: false, can_truncate: false,
      });
    }
    const { rows } = await db.query(`SELECT
      has_sequence_privilege($1,'public.invoice_review_audit_id_seq','USAGE') can_use,
      has_sequence_privilege($1,'public.invoice_review_audit_id_seq','UPDATE') can_rewrite`, [role]);
    expect(rows[0]).toEqual({ can_use: role === "service_role", can_rewrite: false });
  }
});
test("automatic generation also uses the atomic writer and audits its committed draft", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async () => {
    expect((await generateInvoicesForPeriod(periodForDate(new Date(period)))).generated).toHaveLength(1);
    expect((await generateInvoicesForPeriod(periodForDate(new Date(period)))).generated).toEqual([]);
  });
  expect(await count("invoice_lines")).toBe(1);
  expect((await db.query("SELECT action FROM invoice_review_audit")).rows).toEqual([{ action: "automatic" }]);
});
test("a rejected line cannot escape a hold by reordering or reassigning source positions", async () => {
  await seedReviewOrder(db, [item(), { ...item(), seller_id: ids.other }]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "reject"));
    await db.exec("UPDATE orders SET items=jsonb_build_array(items->1,items->0)");
    expect(prepareReview(await reviewSnapshot(client, period)).groups.every(group => group.blockers.length > 0)).toBe(true);
    await expect(mutateReview(client, ids.actor, await input(client, "approve", { sellerId: ids.seller })))
      .rejects.toMatchObject({ status: 400 });
  });
});
test("old insert paths cannot bypass a saved review workspace", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "reject"));
  });
  await expect(db.query(`INSERT INTO invoices(invoice_number,seller_id,period_start,period_end,
    total_gross_cents,total_commission_cents,total_net_cents,status)
    VALUES('FORBIDDEN',$1,'2020-01-01','2020-01-15',1000,100,900,'draft')`, [ids.seller]))
    .rejects.toMatchObject({ message: "manual_review_required" });
  expect(await count("invoices")).toBe(0);
});
test("exact-group approval inserts a draft and all lines atomically without touching source orders", async () => {
  await seedReviewOrder(db, [item(), item()]);
  const before = (await db.query("SELECT items FROM orders")).rows;
  await db.exec("SET ROLE service_role");
  await withReviewBackend(db, async client => {
    const result = await mutateReview(client, ids.actor, await input(client, "approve"));
    expect(result.invoiceId).toBeTruthy();
    expect((await reviewSnapshot(client, period)).audit).toHaveLength(1);
    expect(prepareReview(await reviewSnapshot(client, period)).groups).toEqual([]);
  });
  await db.exec("RESET ROLE");
  expect(await count("invoices")).toBe(1);
  expect(await count("invoice_lines")).toBe(2);
  expect((await db.query("SELECT status,total_gross_cents,total_net_cents FROM invoices")).rows[0])
    .toMatchObject({ status: "draft", total_gross_cents: 2000, total_net_cents: 1304 });
  expect((await db.query("SELECT items FROM orders")).rows).toEqual(before);
});
test("a failed line insert rolls back numbering, invoice, review revision and audit", async () => {
  await seedReviewOrder(db, [item()]);
  await db.exec("ALTER TABLE invoice_lines ADD CONSTRAINT synthetic_failure CHECK(product_title<>'Fixture product')");
  await withReviewBackend(db, async client => {
    await expect(mutateReview(client, ids.actor, await input(client, "approve"))).rejects.toMatchObject({ status: 409 });
  });
  for (const table of ["invoice_sequence", "invoices", "invoice_lines", "invoice_review_periods", "invoice_review_audit"]) expect(await count(table)).toBe(0);
});
test("reject persists its reason, blocks cron/manual period generation and reopens with history", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "reject"));
    let snapshot = await reviewSnapshot(client, period);
    expect(prepareReview(snapshot).groups[0].rejected).toBe(true);
    expect(snapshot.holds[0].reason).toBe("Verified fixture evidence");
    expect((await generateInvoicesForPeriod(periodForDate(new Date(period)))).generated).toEqual([]);
    await expect(mutateReview(client, ids.actor, await input(client, "approve"))).rejects.toMatchObject({ status: 400 });
    await mutateReview(client, ids.actor, await input(client, "reopen"));
    snapshot = await reviewSnapshot(client, period);
    expect(prepareReview(snapshot).groups[0].rejected).toBe(false);
    expect(snapshot.audit.map(entry => entry.action)).toEqual(["reject", "reopen"]);
    await mutateReview(client, ids.actor, await input(client, "approve"));
  });
  expect(await count("invoices")).toBe(1);
});
test("unknown VAT is not guessed; a documented correction unblocks the entire seller period", async () => {
  await seedReviewOrder(db, [item(), { ...item(), id: "legacy-cart", vat_rate: undefined }]);
  await withReviewBackend(db, async client => {
    expect(prepareReview(await reviewSnapshot(client, period)).groups[0].blockers.length).toBeGreaterThan(0);
    await expect(mutateReview(client, ids.actor, await input(client, "approve"))).rejects.toMatchObject({ status: 400 });
    await mutateReview(client, ids.actor, await input(client, "save", { edits: [{
      key: `${ids.order}:1`, reason: "Verified VAT evidence", changes: { vat_rate: 12 },
    }] }));
    const snapshot = await reviewSnapshot(client, period);
    expect(snapshot.edits[0].sourceItem).toMatchObject({ id: "legacy-cart" });
    expect(prepareReview(snapshot).groups[0].blockers).toEqual([]);
    await mutateReview(client, ids.actor, await input(client, "approve"));
  });
  expect(await count("invoice_lines")).toBe(2);
});
test("unknown seller allocation blocks the whole order until explicitly resolved", async () => {
  await seedReviewOrder(db, [item(), { ...item(), seller_id: "legacy-seller" }]);
  await withReviewBackend(db, async client => {
    expect(prepareReview(await reviewSnapshot(client, period)).groups.every(group => group.blockers.length > 0)).toBe(true);
    await mutateReview(client, ids.actor, await input(client, "save", { edits: [{
      key: `${ids.order}:1`, reason: "Seller identity evidence", changes: { seller_id: ids.seller },
    }] }));
    await mutateReview(client, ids.actor, await input(client, "approve"));
  });
  expect(await count("invoices")).toBe(1);
  expect(await count("invoice_lines")).toBe(2);
});
test("stale source or revision refuses decisions and makes no financial writes", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    const old = await input(client, "approve");
    await db.exec("UPDATE orders SET total_cents=total_cents+1");
    await expect(mutateReview(client, ids.actor, old)).rejects.toMatchObject({ status: 409 });
    const reject = await input(client, "reject");
    await mutateReview(client, ids.actor, reject);
    await expect(mutateReview(client, ids.actor, reject)).rejects.toMatchObject({ status: 409 });
  });
  expect(await count("invoices")).toBe(0);
});
test("two concurrent approvals cannot issue duplicate invoices", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    const request = await input(client, "approve");
    const results = await Promise.allSettled([mutateReview(client, ids.actor, request), mutateReview(client, ids.actor, request)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  });
  expect(await count("invoices")).toBe(1);
  expect(await count("invoice_review_audit")).toBe(1);
});
test("approved group never bills another seller in the same period", async () => {
  await seedReviewOrder(db, [item(), { ...item(), seller_id: ids.other }]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "approve"));
    const groups = prepareReview(await reviewSnapshot(client, period)).groups;
    expect(groups.map(group => group.sellerId)).toEqual([ids.other]);
  });
  expect((await db.query("SELECT seller_id,total_gross_cents FROM invoices")).rows)
    .toEqual([{ seller_id: ids.seller, total_gross_cents: 1000 }]);
});
test("recorded snapshots cannot be rewritten through correction fields", async () => {
  await seedReviewOrder(db, [{ ...item(), ...commissionSnapshot(10, 1, 5) }]);
  await withReviewBackend(db, async client => {
    const snapshot = await reviewSnapshot(client, period);
    for (const changes of [{ net_cents: 999 }, { vat_rate: 21 }, { price: 20 }, { seller_id: "not-uuid" }]) {
      expect(() => validateReviewEdits([{ key: `${ids.order}:0`, reason: "Evidence", changes }], snapshot)).toThrow();
    }
  });
});
test("changed original positions invalidate saved corrections instead of silently replaying them", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "save", {
      edits: [{ key: `${ids.order}:0`, reason: "Evidence", changes: { title: "Corrected name" } }],
    }));
    await db.exec(`UPDATE orders SET items=jsonb_set(items,'{0,title}','"Changed source"')`);
    expect(prepareReview(await reviewSnapshot(client, period)).groups[0].blockers.join(" ")).toContain("mainījusies");
  });
});
test("numeric corrections require reconciliation to the paid gross including delivery", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    await mutateReview(client, ids.actor, await input(client, "save", {
      edits: [{ key: `${ids.order}:0`, reason: "Evidence", changes: { price: 12 } }],
    }));
    expect(prepareReview(await reviewSnapshot(client, period)).groups[0].blockers.join(" ")).toContain("nesakrīt");
    await expect(mutateReview(client, ids.actor, await input(client, "approve"))).rejects.toMatchObject({ status: 400 });
  });
});
test("consent and seller details are not overridden by an approval", async () => {
  await seedReviewOrder(db, [item()]);
  await db.exec("UPDATE sellers SET self_billing_agreed=false");
  await withReviewBackend(db, async client => {
    await expect(mutateReview(client, ids.actor, await input(client, "approve"))).rejects.toMatchObject({ status: 400 });
    expect(JSON.stringify(reviewView(await reviewSnapshot(client, period), period))).not.toContain("nonfunctional-fixture");
  });
});
test("review GET and POST authenticate before body parsing or database review access", async () => {
  const request = (auth: boolean, body = "{") => new Request("https://example.invalid/api/admin/invoice-reviews?period=invalid", {
    method: "POST", headers: auth ? { authorization: "Bearer fixture" } : {}, body,
  });
  await withReviewBackend(db, async () => {
    expect((await GET(new Request("https://example.invalid/api/admin/invoice-reviews"))).status).toBe(401);
    expect((await POST(request(false))).status).toBe(401);
    expect((await POST(request(true))).status).toBe(403);
  }, "spoofed");
  expect(await count("invoice_review_audit")).toBe(0);
});
test("verified API returns private view, rejects malformed and forged financial payloads", async () => {
  await seedReviewOrder(db, [item()]);
  await withReviewBackend(db, async client => {
    const response = await GET(new Request(`https://example.invalid/api/admin/invoice-reviews?period=${period}`,
      { headers: { authorization: "Bearer fixture" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Authorization");
    const body = await input(client, "approve", { p_invoice: { total_net_cents: 999999 } });
    expect((await POST(new Request("https://example.invalid/api/admin/invoice-reviews", {
      method: "POST", headers: { authorization: "Bearer fixture" }, body: JSON.stringify(body),
    }))).status).toBe(400);
  });
  expect(await count("invoices")).toBe(0);
});
