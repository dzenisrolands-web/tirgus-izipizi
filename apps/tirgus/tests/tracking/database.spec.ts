import { test, expect } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// This is an isolated in-memory PostgreSQL fixture, NOT a hosted-schema attestation.
// No connection string, disk directory or production secret can be consumed here.
let db: PGlite;
const admin = "10000000-0000-4000-8000-000000000001";
const userA = "10000000-0000-4000-8000-000000000002";
const userB = "10000000-0000-4000-8000-000000000003";
const sellerA = "20000000-0000-4000-8000-000000000001";
const sellerB = "20000000-0000-4000-8000-000000000002";
const orderId = "30000000-0000-4000-8000-000000000001";
const baseItems = [
  { id: "same-listing", variant_id: "small", seller_id: sellerA, title: "Small", price: 4, quantity: 2 },
  { id: "same-listing", variant_id: "large", seller_id: sellerA, title: "Large", price: 7, quantity: 1 },
  { id: "other", seller_id: sellerB, title: "Other", price: 5, quantity: 1 },
];
test.beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$
      SELECT (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid;
    $$;
    CREATE TABLE public.sellers(id uuid PRIMARY KEY,user_id uuid,name text,farm_name text,home_locker_ids text[]);
    CREATE TABLE public.orders(id uuid PRIMARY KEY,order_number text UNIQUE,status text,payment_status text,
      created_at timestamptz DEFAULT now(),paid_at timestamptz,items jsonb,seller_ids text[],
      delivery_type text,delivery_info jsonb,locker_code text,seller_confirmations jsonb,buyer_id uuid);
    ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,UPDATE ON orders TO authenticated;
    CREATE POLICY fixture_existing_read ON orders FOR SELECT TO authenticated USING(true);
    INSERT INTO auth.users VALUES('${admin}','{"is_super_admin":true}'),('${userA}','{}'),('${userB}','{}');
    INSERT INTO sellers VALUES('${sellerA}','${userA}','A','A',ARRAY['brivibas']),
      ('${sellerB}','${userB}','B','B',ARRAY['salaspils']);
  `);
  await db.exec(readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612170001_order_tracking.sql"), "utf8"));
  await db.exec(readFileSync(resolve(__dirname, "../../../../supabase/migrations/202612200001_order_tracking_reminders.sql"), "utf8"));
});
test.afterAll(async () => { await db?.close(); });
test.beforeEach(async () => {
  await db.exec("RESET ROLE; SELECT set_config('request.jwt.claims','',false); TRUNCATE orders CASCADE;");
  await db.query(`INSERT INTO orders(id,order_number,status,payment_status,paid_at,items,seller_ids,delivery_type,delivery_info)
    VALUES($1,'TRG-FIXTURE','paid','paid',now()-interval '1 hour',$2::jsonb,$3::text[],'locker',
      '{"locker_id":"brivibas","locker_name":"Fixture locker"}')`, [orderId, JSON.stringify(baseItems), [sellerA,sellerB]]);
  await db.query("SELECT order_tracking_initialize($1,false)", [orderId]);
});
const shipments = async () => (await db.query<{ id: string; seller_id: string; state: string; revision: number; allocations: unknown }>(
  "SELECT id,seller_id,state,revision,allocations FROM order_tracking_shipments ORDER BY seller_id,id")).rows;
async function change(id: string, revision: number, action: string, extra: Record<string, unknown> = {}, actor = userA) {
  return db.query("SELECT order_tracking_transition($1,$2,$3,$4::jsonb)", [
    id, actor, revision, JSON.stringify({ action, ...extra }),
  ]);
}
const future = () => new Date(Date.now()+3600_000).toISOString();
const deposit = () => ({ atDestination: true, collectBy: future() });
const assign = (id: string, revision: number, lockerCode = "004821") =>
  change(id,revision,"assign_code",{ lockerCode },admin);

test("migration enrolls new orders once and preserves variants and quantities", async () => {
  expect(await shipments()).toHaveLength(2);
  expect((await shipments())[0].allocations).toEqual([{ itemIndex: 0, quantity: 2 }, { itemIndex: 1, quantity: 1 }]);
  await db.query("SELECT order_tracking_initialize($1,false)", [orderId]);
  expect(await shipments()).toHaveLength(2);
  expect((await db.query("SELECT * FROM order_tracking_events WHERE kind='created'")).rows).toHaveLength(1);
});
test("seller A cannot update seller B and ordinary metadata cannot grant admin", async () => {
  const b = (await shipments())[1];
  await expect(change(b.id,0,"confirm",{ promisedReadyAt: future() })).rejects.toThrow("Forbidden");
  expect((await shipments())[1].state).toBe("awaiting_confirmation");
});
test("stale concurrent revisions cannot overwrite a previous confirmation", async () => {
  const s = (await shipments())[0];
  await change(s.id,0,"confirm",{ promisedReadyAt: future() });
  await expect(change(s.id,0,"confirm",{ promisedReadyAt: future() })).rejects.toThrow("Revision conflict");
});
test("one ready shipment never makes the whole multi-producer order ready", async () => {
  const s = (await shipments())[0];
  await change(s.id,0,"confirm",{ promisedReadyAt: future() });
  await assign(s.id,1);
  await change(s.id,2,"ready",deposit());
  expect((await db.query<{ status: string; payment_status: string }>("SELECT status,payment_status FROM orders")).rows[0])
    .toEqual({ status: "processing", payment_status: "paid" });
  expect((await db.query("SELECT * FROM order_tracking_events WHERE kind='all_ready'")).rows).toHaveLength(0);
});
test("handover is not destination readiness and transferred parcels require operator confirmation", async () => {
  const s = (await shipments())[0];
  await change(s.id,0,"confirm",{ promisedReadyAt: future() });
  await change(s.id,1,"handover");
  expect((await db.query("SELECT ready_at,locker_code FROM order_tracking_shipments WHERE id=$1",[s.id])).rows[0])
    .toEqual({ ready_at: null, locker_code: null });
  await expect(change(s.id,2,"ready",deposit())).rejects.toThrow("Operator must verify");
  await assign(s.id,2);
  await change(s.id,3,"ready",deposit(),admin);
});
test("collection requires actual readiness; destination checkbox and deadline are mandatory", async () => {
  const s = (await shipments())[0];
  await expect(change(s.id,0,"collect")).rejects.toThrow("Ready before");
  await change(s.id,0,"confirm",{ promisedReadyAt: future() });
  await expect(change(s.id,1,"ready",{ ...deposit(), atDestination: false })).rejects.toThrow("Destination deposit");
  await expect(change(s.id,1,"ready",{ ...deposit(), collectBy: "2020-01-01T00:00:00Z" })).rejects.toThrow("deadline");
});
test("split conserves every original quantity and keeps other variants separate", async () => {
  const s = (await shipments())[0];
  await change(s.id,0,"split",{ allocations: [{ itemIndex: 0, quantity: 1 }] });
  const a = (await shipments()).filter(x=>x.seller_id===sellerA);
  expect(a).toHaveLength(2);
  expect(a.flatMap(x=>x.allocations)).toEqual(expect.arrayContaining([
    { itemIndex: 0, quantity: 1 }, { itemIndex: 1, quantity: 1 },
  ]));
  const sum = await db.query<{ total: number }>("SELECT sum((a->>'quantity')::int)::int total FROM order_tracking_shipments, jsonb_array_elements(allocations) a WHERE seller_id=$1",[sellerA]);
  expect(sum.rows[0].total).toBe(3);
});
for (const allocations of [
  [{ itemIndex: 0, quantity: 3 }], [{ itemIndex: 2, quantity: 1 }],
  [{ itemIndex: 0, quantity: 1 }, { itemIndex: 0, quantity: 1 }],
  [{ itemIndex: 0, quantity: 2 }, { itemIndex: 1, quantity: 1 }],
]) test(`invalid split is atomic: ${JSON.stringify(allocations)}`, async () => {
  const s = (await shipments())[0];
  await expect(change(s.id,0,"split",{ allocations })).rejects.toThrow();
  expect(await shipments()).toHaveLength(2);
  expect((await shipments())[0].revision).toBe(0);
});
test("direct legacy status, destination, snapshot and PIN writes are blocked", async () => {
  await expect(db.query("UPDATE orders SET status='shipped' WHERE id=$1",[orderId])).rejects.toThrow("tracking transitions");
  await expect(db.query("UPDATE orders SET locker_code='9999' WHERE id=$1",[orderId])).rejects.toThrow("tracking transitions");
  await expect(db.query("UPDATE orders SET items='[]' WHERE id=$1",[orderId])).rejects.toThrow("immutable");
});
test("all cancelled parts project terminal cancellation without erasing paid money", async () => {
  for (const s of await shipments()) await change(s.id,0,"cancel",{ reason: "Operator review" },admin);
  expect((await db.query("SELECT status,payment_status FROM orders")).rows[0]).toEqual({ status: "cancelled", payment_status: "paid" });
});
test("destination changes require admin and recorded buyer consent", async () => {
  const s = (await shipments())[0];
  const command = { destination: { locker_id: "salaspils" }, reason: "Buyer email reference" };
  await expect(change(s.id,0,"move",{ ...command, buyerConsented: true })).rejects.toThrow("Consented operator");
  await expect(change(s.id,0,"move",{ ...command, buyerConsented: false },admin)).rejects.toThrow("Consented operator");
  await change(s.id,0,"move",{ ...command, buyerConsented: true },admin);
  expect((await db.query("SELECT original_destination,destination FROM order_tracking_shipments WHERE id=$1",[s.id])).rows[0])
    .toMatchObject({ original_destination: { locker_id: "brivibas" }, destination: { locker_id: "salaspils" } });
});
test("public RPC exposes durations, not volumes, only for complete real chains", async () => {
  expect((await db.query("SELECT * FROM order_tracking_public_averages($1::uuid[])",[[sellerA,sellerB]])).rows).toEqual([]);
  const s = (await shipments())[0];
  await change(s.id,0,"confirm",{ promisedReadyAt: future() });
  await assign(s.id,1);
  await change(s.id,2,"ready",deposit());
  await db.exec("SET ROLE anon");
  const result = await db.query("SELECT * FROM order_tracking_public_averages($1::uuid[])",[[sellerA,sellerB]]);
  expect(result.rows).toHaveLength(1);
  expect(Object.keys(result.rows[0] as object).sort()).toEqual(["average_confirmation_hours","average_ready_hours","seller_id"]);
  await expect(db.query("SELECT * FROM order_tracking_shipments")).rejects.toThrow("permission denied");
  await db.exec("RESET ROLE");
  await db.query("UPDATE order_tracking_orders SET is_test=true WHERE order_id=$1",[orderId]);
  expect((await db.query("SELECT * FROM order_tracking_public_averages($1::uuid[])",[[sellerA]])).rows).toEqual([]);
});
test("only admin can assign a code after confirmation, without marking the shipment ready",async()=>{
  const s=(await shipments())[0];
  await expect(assign(s.id,0)).rejects.toThrow("Confirm delivery");
  await change(s.id,0,"confirm",{promisedReadyAt:future()});
  await expect(change(s.id,1,"assign_code",{lockerCode:"004821"})).rejects.toThrow("Only super admin");
  await assign(s.id,1);
  const row=(await db.query<{state:string;locker_code:string;locker_code_assigned_by:string;locker_code_assigned_at:unknown;ready_at:unknown}>(
    "SELECT state,locker_code,locker_code_assigned_by,locker_code_assigned_at,ready_at FROM order_tracking_shipments WHERE id=$1",[s.id])).rows[0];
  expect(row).toMatchObject({state:"preparing",locker_code:"004821",locker_code_assigned_by:admin,ready_at:null});
  expect(row.locker_code_assigned_at).not.toBeNull();
  const jobs=await db.query<{audience:string;details:unknown}>(
    "SELECT b.audience,e.details FROM order_tracking_outbox b JOIN order_tracking_events e ON e.id=b.event_id WHERE e.shipment_id=$1 AND e.kind='assign_code'",[s.id]);
  expect(jobs.rows).toHaveLength(2);
  expect(jobs.rows.every(j=>j.audience===sellerA)).toBe(true);
  expect(JSON.stringify(jobs.rows)).not.toContain("004821");
});
test("deposit requires the existing admin code and cannot supply or replace it",async()=>{
  const s=(await shipments())[0];
  await change(s.id,0,"confirm",{promisedReadyAt:future()});
  await expect(change(s.id,1,"ready",deposit())).rejects.toThrow("Super admin must assign");
  await assign(s.id,1);
  await expect(change(s.id,2,"ready",{...deposit(),lockerCode:"FAKE-9999"})).rejects.toThrow("cannot supply");
  await change(s.id,2,"ready",deposit());
  expect((await db.query("SELECT state,locker_code FROM order_tracking_shipments WHERE id=$1",[s.id])).rows[0])
    .toEqual({state:"ready",locker_code:"004821"});
  await expect(change(s.id,3,"assign_code",{lockerCode:"999999",reason:"correction"},admin)).rejects.toThrow("before assigning");
  await expect(change(s.id,3,"clear_code",{reason:"correction"},admin)).rejects.toThrow("before deposit");
});
test("code corrections require reasons and moving the destination clears the old code",async()=>{
  const s=(await shipments())[0];
  await change(s.id,0,"confirm",{promisedReadyAt:future()});
  await assign(s.id,1);
  await expect(assign(s.id,2,"006543")).rejects.toThrow("requires a reason");
  await change(s.id,2,"assign_code",{lockerCode:"006543",reason:"External code 004821 replaced by 006543"},admin);
  const events=await db.query("SELECT details FROM order_tracking_events WHERE shipment_id=$1",[s.id]);
  expect(JSON.stringify(events.rows)).not.toMatch(/004821|006543/);
  await expect(change(s.id,3,"clear_code",{reason:"manual cancellation"})).rejects.toThrow("Only super admin");
  await change(s.id,3,"move",{destination:{locker_id:"salaspils"},buyerConsented:true,reason:"Buyer agreed"},admin);
  expect((await db.query("SELECT locker_code,locker_code_assigned_at,locker_code_assigned_by FROM order_tracking_shipments WHERE id=$1",[s.id])).rows[0])
    .toEqual({locker_code:null,locker_code_assigned_at:null,locker_code_assigned_by:null});
  await expect(change(s.id,4,"ready",deposit(),admin)).rejects.toThrow("Super admin must assign");
});
test("a reserved parcel must be cleared by admin before splitting and codes are not duplicated",async()=>{
  const s=(await shipments())[0];
  await change(s.id,0,"confirm",{promisedReadyAt:future()});
  await assign(s.id,1);
  await expect(change(s.id,2,"split",{allocations:[{itemIndex:0,quantity:1}]})).rejects.toThrow("clear the assigned code");
  await change(s.id,2,"clear_code",{reason:"Repack before manual rebooking"},admin);
  await change(s.id,3,"split",{allocations:[{itemIndex:0,quantity:1}]});
  expect((await db.query("SELECT locker_code FROM order_tracking_shipments WHERE seller_id=$1",[sellerA])).rows)
    .toEqual([{locker_code:null},{locker_code:null}]);
});
test("renewal is throttled and revocation rotates the nonce", async () => {
  const s = (await shipments())[0];
  const before = (await db.query("SELECT access_nonce FROM order_tracking_orders")).rows[0];
  await change(s.id,0,"revoke_link",{},admin);
  expect((await db.query("SELECT access_nonce FROM order_tracking_orders")).rows[0]).not.toEqual(before);
  await db.query("SELECT order_tracking_renew('TRG-FIXTURE')");
  await db.query("SELECT order_tracking_renew('TRG-FIXTURE')");
  expect((await db.query("SELECT * FROM order_tracking_events WHERE kind='link_requested'")).rows).toHaveLength(1);
});
test("ordinary authenticated SQL cannot read other producers' full order or write payment",async()=>{
  await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:userA,role:"authenticated",app_metadata:{}})]);
  await db.exec("SET ROLE authenticated");
  expect((await db.query("SELECT * FROM orders")).rows).toEqual([]);
  await db.exec("RESET ROLE; SELECT set_config('request.jwt.claims','',false)");
  await db.query("UPDATE orders SET buyer_id=$1",[userA]);
  await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:userA,role:"authenticated",app_metadata:{}})]);
  await db.exec("CREATE POLICY fixture_existing_update ON orders FOR UPDATE TO authenticated USING(true); SET ROLE authenticated");
  await expect(db.query("UPDATE orders SET payment_status='failed'")).rejects.toThrow("tracking API");
  await db.exec("RESET ROLE; SELECT set_config('request.jwt.claims','',false); DROP POLICY fixture_existing_update ON orders");
});
test("verified callback's existing failed-to-paid retry transition is permitted",async()=>{
  await db.exec("TRUNCATE orders CASCADE");
  await db.query(`INSERT INTO orders(id,order_number,status,payment_status,items,seller_ids,delivery_type,delivery_info)
    VALUES($1,'TRG-RETRY','pending','failed',$2::jsonb,$3::text[],'locker','{"locker_id":"brivibas"}')`,
    [orderId,JSON.stringify(baseItems),[sellerA,sellerB]]);
  await db.query("SELECT order_tracking_initialize($1,false)",[orderId]);
  await db.query("UPDATE orders SET status='paid',payment_status='paid',paid_at=now() WHERE id=$1",[orderId]);
  expect((await db.query("SELECT * FROM order_tracking_events WHERE kind='paid'")).rows).toHaveLength(1);
});
test("claim leases do not double-send and unknown outcomes enter manual review", async () => {
  const first = await db.query<{ job: { id: string; claim_token: string } }>("SELECT order_tracking_claim_job() job");
  const second = await db.query<{ job: { id: string } }>("SELECT order_tracking_claim_job() job");
  expect(first.rows[0].job.id).not.toBe(second.rows[0].job.id);
  await expect(db.query("SELECT order_tracking_finish_job($1,$2,'accepted',NULL)",[first.rows[0].job.id,admin])).rejects.toThrow("Lost");
  await db.query("UPDATE order_tracking_outbox SET lease_until=now()-interval '1 minute' WHERE id=$1",[first.rows[0].job.id]);
  await db.query("SELECT order_tracking_claim_job()");
  expect((await db.query("SELECT state FROM order_tracking_outbox WHERE id=$1",[first.rows[0].job.id])).rows[0]).toEqual({ state: "review" });
});
