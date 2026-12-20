import { test, expect } from "@playwright/test";
import { lineCommission } from "../../lib/commission";
import { buyerEmail, sellerEmail, ids, future, orderVerificationFixture } from "./fixture";

let f: Awaited<ReturnType<typeof orderVerificationFixture>>;
const envNames = [
  "ORDER_TRACKING_NOTIFICATIONS_ENABLED", "ORDER_TRACKING_TEST_EMAILS", "ORDER_TRACKING_TEST_RECIPIENTS",
  "RESEND_API_KEY", "EMAIL_FROM", "ESTERIA_API_KEY", "VAPID_PRIVATE_KEY",
];
let prior: Record<string, string | undefined>;
const collectionDeadline = () => new Date(Date.now() + 24 * 3_600_000).toISOString();
test.beforeEach(async () => {
  prior = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    ORDER_TRACKING_NOTIFICATIONS_ENABLED: "true", ORDER_TRACKING_TEST_EMAILS: "false",
    ORDER_TRACKING_TEST_RECIPIENTS: "", RESEND_API_KEY: "nonfunctional-workflow-email",
    EMAIL_FROM: "fixture@example.invalid", ESTERIA_API_KEY: "nonfunctional-workflow-sms",
    VAPID_PRIVATE_KEY: "nonfunctional-workflow-push",
  });
  f = await orderVerificationFixture();
});
test.afterEach(async () => {
  await f?.close();
  for (const [name, value] of Object.entries(prior)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});
async function prepare(seller = ids.sellerA, code = "DEMO-4821") {
  const shipment = (await f.shipments()).find(s => s.seller_id === seller)!;
  const actor = seller === ids.sellerA ? ids.userA : ids.userB;
  await f.change(shipment.id, actor, "confirm", { promisedReadyAt: future() });
  await f.change(shipment.id, ids.admin, "assign_code", { lockerCode: code });
  return shipment;
}
async function ready(seller = ids.sellerA, code = "DEMO-4821") {
  const shipment = await prepare(seller, code);
  await f.change(shipment.id, seller === ids.sellerA ? ids.userA : ids.userB,
    "ready", { atDestination: true, collectBy: collectionDeadline() });
  return shipment;
}
const state = async () => (await f.db.query("SELECT status,payment_status FROM orders WHERE id=$1", [ids.order])).rows[0];

test("two-seller order preserves money from unpaid through partial readiness and collection", async () => {
  const financial = await f.financialState();
  expect(f.items).toHaveLength(3);
  expect(new Set(f.items.map(item => item.vat_rate))).toEqual(new Set([5, 12]));
  for (const item of f.items) {
    expect(item.commission_cents).toBe(item.commission_net_cents + item.commission_vat_cents);
    expect(item.net_cents + item.commission_cents).toBe(item.line_gross_cents);
    expect(item).toMatchObject(lineCommission(item));
  }
  await f.drain();
  expect(f.deliveries.email).toHaveLength(1);
  expect(f.deliveries.email[0].to).toBe(buyerEmail);
  expect(f.deliveries.email[0].subject).not.toContain("apmaksāts");
  expect(f.deliveries.sms).toEqual([]);
  expect((await f.projection()).shipments.every(s => s.lockerCode === null)).toBe(true);
  await f.pay();
  f.clearDeliveries();
  await f.drain();
  expect(f.deliveries.email.map(message => message.to).sort()).toEqual(
    [buyerEmail, sellerEmail(ids.sellerA), sellerEmail(ids.sellerB)].sort());
  for (const message of f.deliveries.email.filter(message => message.to !== buyerEmail)) {
    expect(message.html).toContain("/dashboard/piegades");
    expect(message.html).not.toContain("#access=");
  }

  const a = await prepare();
  expect((await f.projection(true)).shipments.find(s => s.id === a.id)!.lockerCode).toBe("DEMO-4821");
  expect((await f.projection()).shipments.find(s => s.id === a.id)!.lockerCode).toBeNull();
  f.clearDeliveries();
  await f.drain();
  expect(f.deliveries.email.some(message => message.to === sellerEmail(ids.sellerA))).toBe(true);
  expect(JSON.stringify(f.deliveries)).not.toContain("DEMO-4821");
  await f.change(a.id, ids.userA, "ready", { atDestination: true, collectBy: collectionDeadline() });
  f.clearDeliveries();
  await f.drain();
  expect(f.deliveries.sms).toHaveLength(1);
  expect(f.deliveries.sms[0].text).toContain("PIN DEMO-4821");
  expect(f.deliveries.email.every(message => !message.subject.includes("Visas atlikušās"))).toBe(true);
  expect(JSON.stringify(f.deliveries.push)).not.toMatch(/DEMO-4821|#access=/);
  expect(JSON.stringify(f.deliveries.email)).not.toContain("DEMO-4821");
  expect(await state()).toEqual({ status: "processing", payment_status: "paid" });
  expect(await f.financialState()).toEqual(financial);

  await f.change(a.id, ids.userA, "collect");
  const b = await ready(ids.sellerB, "DEMO-6543");
  f.clearDeliveries();
  await f.drain();
  expect(f.deliveries.sms).toHaveLength(1);
  expect(f.deliveries.sms[0].text).toContain("DEMO-6543");
  expect(f.deliveries.email.some(message => message.subject.includes("Visas atlikušās"))).toBe(true);
  expect(await state()).toEqual({ status: "shipped", payment_status: "paid" });
  const count = JSON.stringify(f.deliveries);
  expect(await f.drain()).toBe(0);
  expect(JSON.stringify(f.deliveries)).toBe(count);
  await f.change(b.id, ids.userB, "collect");
  await f.drain();
  expect(await state()).toEqual({ status: "delivered", payment_status: "paid" });
  expect((await f.projection()).shipments.every(s => s.lockerCode === null)).toBe(true);
  expect(await f.financialState()).toEqual(financial);
});

test("unpaid orders cannot be confirmed and emit no seller-paid or pickup notification", async () => {
  const before = await f.financialState();
  const a = (await f.shipments())[0];
  await expect(f.change(a.id, ids.userA, "confirm", { promisedReadyAt: future() })).rejects.toThrow("Paid active order");
  await f.drain();
  expect(f.deliveries.sms).toEqual([]);
  expect(f.deliveries.email.every(message => message.to === buyerEmail)).toBe(true);
  expect(await f.financialState()).toEqual(before);
});

test("handover is not destination readiness and cannot disclose the assigned PIN", async () => {
  await f.pay();
  const a = await prepare();
  await f.change(a.id, ids.userA, "handover");
  await f.drain();
  expect(f.deliveries.sms).toEqual([]);
  expect((await f.projection()).shipments.find(s => s.id === a.id)!.lockerCode).toBeNull();
  await expect(f.change(a.id, ids.userA, "ready", { atDestination: true, collectBy: future() }))
    .rejects.toThrow("Operator must verify");
});

test("collected parcels suppress delayed ready jobs and stale code assignments", async () => {
  await f.pay();
  const a = await ready();
  await f.change(a.id, ids.userA, "collect");
  await f.drain();
  expect(f.deliveries.sms).toEqual([]);
  expect(JSON.stringify(f.deliveries)).not.toContain("DEMO-4821");
  expect((await f.db.query("SELECT state FROM order_tracking_outbox WHERE outcome='not_applicable'")).rows.length).toBeGreaterThan(0);
});

test("a no-longer-paid order cannot send queued pickup notices", async () => {
  await f.pay();
  await ready();
  await f.db.query("UPDATE orders SET payment_status='failed' WHERE id=$1", [ids.order]);
  await f.drain();
  expect(f.deliveries.sms).toEqual([]);
  expect(f.deliveries.email.some(message => message.subject.includes("klienta pakomātā"))).toBe(false);
  expect((await f.projection()).shipments.every(s => s.lockerCode === null)).toBe(true);
});

test("incomplete pickup data requires review instead of sending a PIN", async () => {
  await f.pay();
  const a = await ready();
  // Simulates inconsistent imported/operator data, not an authorized transition.
  await f.db.query("UPDATE order_tracking_shipments SET collect_by=NULL WHERE id=$1", [a.id]);
  await f.drain();
  expect(f.deliveries.sms).toEqual([]);
  const jobs = await f.db.query<{ state: string }>(`SELECT b.state FROM order_tracking_outbox b
    JOIN order_tracking_events e ON e.id=b.event_id WHERE e.shipment_id=$1 AND e.kind='ready'`, [a.id]);
  expect(jobs.rows).toHaveLength(3);
  expect(jobs.rows.every(row => row.state === "review")).toBe(true);
});

test("seller reminders target only unconfirmed parts and do not repeat", async () => {
  await f.pay();
  const a = (await f.shipments())[0];
  await f.change(a.id, ids.userA, "confirm", { promisedReadyAt: future() });
  await f.drain();
  f.clearDeliveries();
  await f.db.query("UPDATE orders SET paid_at=now()-interval '31 minutes' WHERE id=$1", [ids.order]);
  await f.drain();
  expect(f.deliveries.email).toHaveLength(1);
  expect(f.deliveries.email[0].to).toBe(sellerEmail(ids.sellerB));
  expect(f.deliveries.email[0].subject).toContain("gaida tavu apstiprinājumu");
  const count = f.deliveries.email.length;
  await f.drain();
  expect(f.deliveries.email).toHaveLength(count);
});

test("late promises create one reminder without changing financial snapshots", async () => {
  await f.pay();
  const a = await prepare();
  await f.drain();
  const before = await f.financialState();
  f.clearDeliveries();
  await f.db.query("UPDATE order_tracking_shipments SET promised_ready_at=now()-interval '1 minute' WHERE id=$1", [a.id]);
  await f.drain();
  expect(f.deliveries.email.filter(message => message.subject.includes("Solītais piegādes laiks"))).toHaveLength(1);
  expect(f.deliveries.sms).toEqual([]);
  expect(await f.drain()).toBe(0);
  expect(await f.financialState()).toEqual(before);
});

test("expired collection reminders never resend an expired PIN", async () => {
  await f.pay();
  const a = await ready();
  await f.drain();
  f.clearDeliveries();
  await f.db.query("UPDATE order_tracking_shipments SET collect_by=now()-interval '1 minute' WHERE id=$1", [a.id]);
  await f.drain();
  expect(f.deliveries.sms).toHaveLength(1);
  expect(f.deliveries.sms[0].text).toContain("termins beidzies");
  expect(f.deliveries.sms[0].text).not.toContain("DEMO-4821");
  expect((await f.projection()).shipments.every(s => s.lockerCode === null)).toBe(true);
});

test("test-mode queue only delivers allowlisted emails, never SMS or push", async () => {
  await f.db.query("UPDATE order_tracking_orders SET is_test=true WHERE order_id=$1", [ids.order]);
  process.env.ORDER_TRACKING_TEST_EMAILS = "true";
  process.env.ORDER_TRACKING_TEST_RECIPIENTS = ` ${buyerEmail.toUpperCase()} `;
  await f.pay();
  await ready();
  await f.drain();
  expect(f.deliveries.email.length).toBeGreaterThan(0);
  expect(f.deliveries.email.every(message => message.to === buyerEmail)).toBe(true);
  expect(f.deliveries.sms).toEqual([]);
  expect(f.deliveries.push).toEqual([]);
});

test("ambiguous email failure enters manual review and is not blindly resent", async () => {
  await f.pay();
  await f.drain();
  f.clearDeliveries();
  f.failEmail(true);
  const a = (await f.shipments())[0];
  await f.change(a.id, ids.userA, "confirm", { promisedReadyAt: future() });
  await f.drain();
  expect(f.deliveries.email).toHaveLength(1);
  expect((await f.db.query("SELECT id FROM order_tracking_outbox WHERE state='review'")).rows).toHaveLength(1);
  expect(await f.drain()).toBe(0);
  expect(f.deliveries.email).toHaveLength(1);
});

test("missing email configuration retries later without duplicate delivery", async () => {
  await f.pay();
  await f.drain();
  f.clearDeliveries();
  delete process.env.RESEND_API_KEY;
  const a = (await f.shipments())[0];
  await f.change(a.id, ids.userA, "confirm", { promisedReadyAt: future() });
  await f.drain();
  expect(f.deliveries.email).toEqual([]);
  const pending = (await f.db.query<{ id: string; attempts: number }>(
    "SELECT id,attempts FROM order_tracking_outbox WHERE state='pending'")).rows;
  expect(pending).toHaveLength(1);
  expect(pending[0].attempts).toBe(1);
  expect(await f.drain()).toBe(0);
  process.env.RESEND_API_KEY = "nonfunctional-workflow-email";
  await f.db.query("UPDATE order_tracking_outbox SET available_at=now()-interval '1 minute' WHERE id=$1", [pending[0].id]);
  await f.drain();
  expect(f.deliveries.email).toHaveLength(1);
  expect(f.deliveries.email[0].idempotencyKey).toBe(`tracking/${pending[0].id}`);
  expect(await f.drain()).toBe(0);
});

test("splitting variants and cancelling fulfillment does not rewrite money or claim a refund", async () => {
  await f.pay();
  const before = await f.financialState();
  const a = (await f.shipments())[0];
  const index = f.items.findIndex(item => item.variant_id === "small");
  await f.change(a.id, ids.userA, "split", { allocations: [{ itemIndex: index, quantity: 1 }] });
  expect(await f.financialState()).toEqual(before);
  for (const s of await f.shipments()) await f.change(s.id, ids.admin, "cancel", { reason: "Manual finance review required" });
  await f.drain();
  expect(await state()).toEqual({ status: "cancelled", payment_status: "paid" });
  expect(await f.financialState()).toEqual(before);
  expect(f.deliveries.sms).toEqual([]);
  expect(f.deliveries.email.every(message => !message.subject.includes("atmaksāts"))).toBe(true);
});
