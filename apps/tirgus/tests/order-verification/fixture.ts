import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeCheckoutItems, orderItemSnapshot, type CheckoutListing } from "../../lib/checkout-items";
import { canonicalCartId } from "../../lib/cart-identity";
import { processTrackingNotifications, type TrackingNotificationSenders } from "../../lib/order-tracking-notifications";
import { projectOrder, type ShipmentRow, type TrackedOrderRow } from "../../lib/order-tracking-server";
import type { SendEmailParams } from "../../lib/email";
import type { PushPayload, PushSub } from "../../lib/push";

export const ids = {
  admin: "10000000-0000-4000-8000-000000000001",
  userA: "10000000-0000-4000-8000-000000000002",
  userB: "10000000-0000-4000-8000-000000000003",
  buyer: "10000000-0000-4000-8000-000000000004",
  sellerA: "20000000-0000-4000-8000-000000000001",
  sellerB: "20000000-0000-4000-8000-000000000002",
  order: "30000000-0000-4000-8000-000000000001",
  listingA: "40000000-0000-4000-8000-000000000001",
  listingB: "40000000-0000-4000-8000-000000000002",
};
export const future = () => new Date(Date.now() + 3_600_000).toISOString();
export const buyerEmail = "buyer@example.invalid";
export const sellerEmail = (id: string) => id === ids.sellerA ? "seller-a@example.invalid" : "seller-b@example.invalid";

/** Synthetic dependency schema, NOT a clone or attestation of hosted Supabase. */
export async function orderVerificationFixture(isTest = false) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$
      SELECT (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid;
    $$;
    CREATE TABLE sellers(id uuid PRIMARY KEY,user_id uuid,name text,farm_name text,
      home_locker_ids text[],email text);
    CREATE TABLE orders(id uuid PRIMARY KEY,order_number text UNIQUE,status text,payment_status text,
      created_at timestamptz DEFAULT now(),paid_at timestamptz,items jsonb,seller_ids text[],
      delivery_type text,delivery_info jsonb,locker_code text,seller_confirmations jsonb,
      buyer_id uuid,buyer_email text,buyer_phone text,total_cents integer,total_amount numeric,
      promo_discount_cents integer);
    CREATE TABLE push_subscriptions(user_id uuid,endpoint text,p256dh text,auth text);
    ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_existing_read ON orders FOR SELECT TO authenticated USING(true);
  `);
  await db.exec(readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612170001_order_tracking.sql"), "utf8"));
  await db.exec(readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612200001_order_tracking_reminders.sql"), "utf8"));
  await db.query("INSERT INTO auth.users VALUES($1,'{\"is_super_admin\":true}'),($2,'{}'),($3,'{}'),($4,'{}')",
    [ids.admin, ids.userA, ids.userB, ids.buyer]);
  for (const [seller, user, name] of [[ids.sellerA, ids.userA, "Producer A"], [ids.sellerB, ids.userB, "Producer B"]]) {
    await db.query("INSERT INTO sellers VALUES($1,$2,$3,$3,ARRAY['brivibas'],$4)",
      [seller, user, name, sellerEmail(seller)]);
  }
  for (const user of [ids.buyer, ids.userA, ids.userB]) {
    await db.query("INSERT INTO push_subscriptions VALUES($1,$2,'nonfunctional','nonfunctional')",
      [user, `https://updates.push.services.mozilla.com/fixture/${user}`]);
  }
  const listings: CheckoutListing[] = [
    { id: ids.listingA, title: "Apples", price: 3.33, quantity: 20, unit: "kg", seller_id: ids.sellerA,
      status: "active", vat_rate: 5, variants: [
        { id: "small", title: "Small", price: 3.33, quantity: 20 },
        { id: "large", title: "Large", price: 7.5, quantity: 20 },
      ] },
    { id: ids.listingB, title: "Bread", price: 9.99, quantity: 20, unit: "gab.", seller_id: ids.sellerB,
      status: "active", vat_rate: 12, variants: [] },
  ];
  const items = normalizeCheckoutItems([
    { id: canonicalCartId(ids.listingA, "small"), listingId: ids.listingA, variantId: "small", quantity: 2 },
    { id: canonicalCartId(ids.listingA, "large"), listingId: ids.listingA, variantId: "large", quantity: 1 },
    { id: ids.listingB, quantity: 1 },
  ], listings).map(orderItemSnapshot);
  const gross = items.reduce((total, item) => total + item.line_gross_cents, 0);
  const total = gross + 600 - 100; // two buyer locker fees and a fixed synthetic promo
  await db.query(`INSERT INTO orders(id,order_number,status,payment_status,items,seller_ids,
      delivery_type,delivery_info,buyer_id,buyer_email,buyer_phone,total_cents,total_amount,promo_discount_cents)
    VALUES($1,'TRG-VERIFY','pending','awaiting',$2::jsonb,$3::text[],'locker',
      '{"locker_id":"brivibas","locker_name":"Fixture destination","delivery_fee_cents":600}',
      $4,$5,'+37120000000',$6,$7,100)`,
  [ids.order, JSON.stringify(items), [ids.sellerA, ids.sellerB], ids.buyer, buyerEmail, total, total / 100]);
  await db.query("SELECT order_tracking_initialize($1,$2)", [ids.order, isTest]);

  // Narrow PostgREST fixture: real sender queries and RPCs hit this in-memory DB.
  const tables = new Set(["orders", "sellers", "order_tracking_orders", "order_tracking_events",
    "order_tracking_shipments", "push_subscriptions"]);
  const backendFailures: string[] = [];
  const fixtureRequest: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://example.invalid") throw new Error("External backend forbidden");
    const headers = new Headers(init?.headers);
    const name = url.pathname.split("/").pop()!;
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const args = JSON.parse(String(init?.body ?? "{}"));
      let value: unknown;
      if (name === "order_tracking_reminders") value = (await db.query<{ value: number }>(
        "SELECT order_tracking_reminders() AS value")).rows[0].value;
      else if (name === "order_tracking_claim_job") value = (await db.query<{ value: unknown }>(
        "SELECT order_tracking_claim_job() AS value")).rows[0].value;
      else if (name === "order_tracking_finish_job") {
        await db.query("SELECT order_tracking_finish_job($1,$2,$3,$4)",
          [args.p_id, args.p_claim, args.p_result, args.p_provider_id]);
        value = null;
      } else throw new Error("Unexpected fixture RPC");
      return Response.json(value);
    }
    if (!tables.has(name) || (init?.method ?? "GET") !== "GET") throw new Error("Unexpected fixture table/method");
    const selected = (url.searchParams.get("select") ?? "*").split(",").map(column => column.trim()).join(",");
    if (!/^(?:\*|[a-z_][a-z_0-9]*(?:,[a-z_][a-z_0-9]*)*)$/.test(selected)) throw new Error("Unexpected fixture projection");
    const filters: string[] = [];
    const values: string[] = [];
    for (const field of ["id", "order_id", "seller_id", "user_id"]) {
      const value = url.searchParams.get(field);
      if (!value) continue;
      if (!value.startsWith("eq.")) throw new Error("Unexpected fixture filter");
      values.push(value.slice(3)); filters.push(`${field}=$${values.length}`);
    }
    const result = await db.query(`SELECT ${selected} FROM ${name}${filters.length ? ` WHERE ${filters.join(" AND ")}` : ""}`, values);
    if (headers.get("accept")?.includes("application/vnd.pgrst.object+json")) {
      if (result.rows.length !== 1) throw new Error("Expected one fixture row");
      return Response.json(result.rows[0]);
    }
    return Response.json(result.rows);
  };
  const offlineFetch: typeof fetch = async (input, init) => {
    try { return await fixtureRequest(input, init); }
    catch (error) {
      const message = error instanceof Error ? error.message : "Fixture backend failed";
      backendFailures.push(message);
      return Response.json({ code: "FIXTURE_BACKEND", message }, { status: 400 });
    }
  };
  const client = createClient("https://example.invalid", "nonfunctional-workflow-service", {
    global: { fetch: offlineFetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const deliveries = {
    email: [] as SendEmailParams[],
    push: [] as { subscriptions: PushSub[]; payload: PushPayload }[],
    sms: [] as { phone: string; text: string }[],
  };
  let emailFailure = false;
  let providerSequence = 0;
  const senders: TrackingNotificationSenders = {
    email: async message => {
      deliveries.email.push(message);
      return emailFailure ? { ok: false, error: "synthetic provider failure" }
        : { ok: true, id: `mock-email-${++providerSequence}` };
    },
    push: async (subscriptions, payload) => {
      deliveries.push.push({ subscriptions, payload });
      return { sent: subscriptions.length, failed: 0 };
    },
    sms: async (phone, text) => {
      deliveries.sms.push({ phone, text });
      return { ok: true, messageId: `mock-sms-${++providerSequence}` };
    },
  };
  async function drain() {
    let total = 0;
    for (let i = 0; i < 10; i++) {
      let result;
      try { result = await processTrackingNotifications(client, 50, senders); }
      catch (error) {
        if (backendFailures.length) throw new Error(`Offline database adapter: ${backendFailures.join("; ")}`);
        throw error;
      }
      if (backendFailures.length) throw new Error(`Offline database adapter: ${backendFailures.join("; ")}`);
      total += result.processed;
      if (result.processed === 0) return total;
    }
    throw new Error("Unexpected unbounded fixture notification queue");
  }
  async function shipments() {
    return (await db.query<ShipmentRow>("SELECT * FROM order_tracking_shipments ORDER BY seller_id,id")).rows;
  }
  async function change(id: string, actor: string, action: string, extra: Record<string, unknown> = {}) {
    const row = (await db.query<{ revision: number }>("SELECT revision FROM order_tracking_shipments WHERE id=$1", [id])).rows[0];
    return db.query("SELECT order_tracking_transition($1,$2,$3,$4::jsonb)",
      [id, actor, row.revision, JSON.stringify({ action, ...extra })]);
  }
  async function projection(manager = false) {
    const order = (await db.query<TrackedOrderRow>("SELECT * FROM orders WHERE id=$1", [ids.order])).rows[0];
    return projectOrder(order, await shipments(), manager);
  }
  const financialState = async () => (await db.query(
    "SELECT items,total_cents,total_amount,promo_discount_cents,delivery_info,seller_ids FROM orders WHERE id=$1", [ids.order])).rows[0];
  const pay = () => db.query("UPDATE orders SET status='paid',payment_status='paid',paid_at=now() WHERE id=$1", [ids.order]);
  const clearDeliveries = () => { deliveries.email.length = 0; deliveries.push.length = 0; deliveries.sms.length = 0; };
  return { db, client, items, deliveries, drain, shipments, change, projection, financialState, pay,
    clearDeliveries, failEmail: (value: boolean) => { emailFailure = value; }, close: () => db.close() };
}
