import { test, expect } from "@playwright/test";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { trackingToken, verifyTrackingToken, trackingCookieName, trackingCookie,
  attachTrackingCookie, trackingLink } from "../../lib/order-tracking-access";
import { createOrderCapability, orderCookieName } from "../../lib/order-access";
import { projectShipment, readTracking, trackingCommand, trackingBody, type ShipmentRow, type TrackedOrderRow } from "../../lib/order-tracking-server";
import { rigaTimeToIso, trackingHeadline, trackingSummary } from "../../lib/order-tracking-model";
import { POST as exchange } from "../../app/api/order-tracking/access/route";
import { POST as manage } from "../../app/api/order-tracking/manage/route";
import { GET as manageRead } from "../../app/api/order-tracking/manage/route";
import { POST as label } from "../../app/api/order-tracking/label/route";
import { processTrackingNotifications } from "../../lib/order-tracking-notifications";
import config from "../../next.config";

const number = "TRG-FIXTURE";
const nonce = "11111111-1111-4111-8111-111111111111";
const expires = () => new Date(Date.now()+86400000).toISOString();
const token = () => trackingToken(number,nonce,expires());
const order: TrackedOrderRow = {
  id: "22222222-2222-4222-8222-222222222222", order_number: number, payment_status: "paid",
  created_at: "2026-12-01T00:00:00Z", paid_at: "2026-12-01T00:00:01Z",
  buyer_id: "buyer", buyer_email: "private@example.invalid",
  items: [{ title: "Eggs", quantity: 1, price: 5, seller_id: "seller-a" }],
};
const shipment = (): ShipmentRow => ({
  id: "33333333-3333-4333-8333-333333333333", order_id: order.id, seller_id: "seller-a",
  seller_name: "Producer", state: "ready", revision: 2, method: "locker",
  allocations: [{ itemIndex: 0, quantity: 1 }], destination: { locker_id: "brivibas", locker_name: "Fixture" },
  confirmed_at: "2026-12-01T01:00:00Z", promised_ready_at: "2026-12-02T00:00:00Z",
  promise_verified: true, handed_over_at: null, ready_at: "2026-12-01T02:00:00Z", collected_at: null,
  collect_by: expires(), locker_code: "987654", issue: null,
  locker_code_assigned_at:"2026-12-01T01:30:00Z",locker_code_assigned_by:"admin",
});
test("assigned code is visible to a manager but absent from the buyer projection before deposit",()=>{
  const row={...shipment(),state:"preparing" as const,ready_at:null,collect_by:null};
  expect(projectShipment(row,order,true).lockerCode).toBe("987654");
  const buyer=projectShipment(row,order);
  expect(buyer.lockerCode).toBeNull();
  expect(buyer).not.toHaveProperty("codeAssignedAt");
  expect(JSON.stringify(buyer)).not.toContain("987654");
  expect(projectShipment({...row,confirmed_at:null},order,true).lockerCode).toBeNull();
  expect(projectShipment(row,{...order,payment_status:"awaiting"},true).lockerCode).toBeNull();
});
type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;
async function backend(handler: Handler, run: () => Promise<void>) {
  const original = globalThis.fetch; const forbidden: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://example.invalid") {
      forbidden.push(url.origin); throw new Error("Only nonfunctional fixture services allowed");
    }
    return handler(url,init ?? {});
  };
  try { await run(); expect(forbidden).toEqual([]); } finally { globalThis.fetch=original; }
}
const request = (path: string, body: unknown, origin = "https://example.invalid") => new Request(`https://example.invalid${path}`, {
  method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body),
});

test("signed tracking link is scoped, expires and uses a non-transmitted fragment", () => {
  const t = token();
  expect(verifyTrackingToken(t)?.orderNumber).toBe(number);
  expect(verifyTrackingToken(t.slice(0,-1)+(t.endsWith("a") ? "b" : "a"))).toBeNull();
  expect(verifyTrackingToken(t,Date.now()+32*86400000)).toBeNull();
  const url = new URL(trackingLink(number,nonce,expires()));
  expect(url.search).toBe("");
  expect(url.hash).toMatch(/^#access=/);
  expect(url.pathname).toBe(`/pasutijums/${number}`);
});
test("tracking cookie cannot serve as the legacy payment retry capability", () => {
  const t=token(); const claim=verifyTrackingToken(t)!;
  const response=attachTrackingCookie(NextResponse.json({ok:true}),t,claim);
  const cookie=response.headers.get("set-cookie")!;
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("Path=/api/order-tracking");
  expect(cookie).not.toContain(orderCookieName(number));
  expect(trackingCookie(new Request("https://example.invalid", {headers:{cookie:cookie.split(";")[0]}}),number)).toBe(t);
  expect(trackingCookie(new Request("https://example.invalid", {headers:{cookie:`${trackingCookieName(number)}=${t}; ${trackingCookieName(number)}=${t}`}}),number)).toBeNull();
});
for (const state of ["preparing","handed_over","collected","cancelled"] as const) {
  test(`buyer projection hides PIN in ${state}`, () => {
    const projected=projectShipment({...shipment(),state},order);
    expect(projected.lockerCode).toBeNull();
    expect(JSON.stringify(projected)).not.toContain("private@example.invalid");
  });
}
test("PIN needs readiness, payment and a future collection deadline", () => {
  expect(projectShipment(shipment(),order).lockerCode).toBe("987654");
  expect(projectShipment({...shipment(),collect_by:"2020-01-01T00:00:00Z"},order).lockerCode).toBeNull();
  expect(projectShipment(shipment(),{...order,payment_status:"awaiting"}).lockerCode).toBeNull();
  expect(()=>projectShipment({...shipment(),seller_id:"other"},order)).toThrow("allocation");
  expect(projectShipment({...shipment(),locker_code_assigned_by:null},order).lockerCode).toBeNull();
});
test("Riga wall time handles winter/summer and rejects ambiguous/nonexistent DST times", () => {
  expect(rigaTimeToIso("2026-12-18T12:30")).toBe("2026-12-18T10:30:00.000Z");
  expect(rigaTimeToIso("2026-06-18T12:30")).toBe("2026-06-18T09:30:00.000Z");
  expect(()=>rigaTimeToIso("2026-03-29T03:30")).toThrow("pulksteņa");
  expect(()=>rigaTimeToIso("2026-10-25T03:30")).toThrow("pulksteņa");
});
test("buyer summary distinguishes waiting, ready, collected, cancelled and expired", () => {
  const s=projectShipment(shipment(),order);
  const result=trackingSummary([s,{...s,id:"b",state:"preparing"},{...s,id:"c",state:"collected"},
    {...s,id:"d",state:"cancelled"},{...s,id:"e",collectBy:"2020-01-01T00:00:00Z"}]);
  expect(result).toMatchObject({ready:1,active:3,collected:1,cancelled:1,expired:1});
});
test("finished orders never show a misleading zero-of-zero readiness headline", () => {
  const s = projectShipment(shipment(), order);
  expect(trackingHeadline(trackingSummary([{ ...s, state: "collected" }]))).toBe("Pasūtījums ir pabeigts");
  expect(trackingHeadline(trackingSummary([{ ...s, state: "cancelled" }]))).toBe("Pasūtījums atcelts");
  expect(trackingHeadline(trackingSummary([s, { ...s, id: "b", state: "preparing" }]))).toBe("1 no 2 atlikušajām daļām gatavas saņemšanai");
});
test("command allowlist drops forged actors/payment values and enforces admin and consent", () => {
  expect(trackingCommand({action:"handover",actorId:"intruder",payment_status:"paid",lockerCode:"bad"},false)).toEqual({action:"handover"});
  for(const action of ["assign_code","clear_code","deliver","cancel","move","revoke_link"]) expect(()=>trackingCommand({action},false)).toThrow();
  expect(()=>trackingCommand({action:"move",lockerId:"tukums",buyerConsented:true,reason:"x"},true)).toThrow();
  expect(()=>trackingCommand({action:"ready",atDestination:false,lockerCode:"1234",collectBy:expires()},true)).toThrow();
  expect(()=>trackingCommand({action:"confirm",promisedReadyAt:"2026-12-18T12:00"},false)).toThrow();
  expect(trackingCommand({action:"assign_code",lockerCode:" 004821 "},true)).toEqual({action:"assign_code",lockerCode:"004821"});
  expect(()=>trackingCommand({action:"ready",atDestination:true,lockerCode:"004821",collectBy:expires()},false)).toThrow("superadmins");
  expect(trackingCommand({action:"ready",atDestination:true,collectBy:expires()},false)).not.toHaveProperty("lockerCode");
});
test("tracking POST rejects cross-origin before any database request", async () => {
  await backend(()=>{throw new Error("No DB access expected");}, async()=>{
    expect((await exchange(request("/access",{token:token()},"https://evil.example.invalid"))).status).toBe(403);
    expect((await manage(request("/manage",{},"https://evil.example.invalid"))).status).toBe(403);
  });
});
test("bounded body reader rejects oversized streamed bodies", async () => {
  await expect(trackingBody(request("/test",{value:"x".repeat(9000)}))).rejects.toThrow("Oversized");
});
test("revoked token is not exchanged for a cookie", async () => {
  await backend(url=>{
    if(url.pathname.endsWith("/orders")) return Response.json({id:order.id});
    if(url.pathname.endsWith("/order_tracking_orders")) return Response.json({
      order_id:order.id,access_nonce:"99999999-9999-4999-8999-999999999999",link_expires_at:expires(),
    });
    throw new Error("Unexpected call");
  },async()=>{
    const res=await exchange(request("/access",{token:token()}));
    expect(res.status).toBe(403);expect(res.headers.get("set-cookie")).toBeNull();
  });
});
test("tracking GET denies bare order numbers without touching orders", async () => {
  await backend(()=>{throw new Error("No reads expected");},async()=>{
    const response=await readTracking(new Request("https://example.invalid/status"),number);
    expect(response.status).toBe(403);
  });
});
test("legitimate checkout capability reads only an allowlisted tracking projection", async () => {
  await backend(url=>{
    if(url.pathname.endsWith("/orders")) return Response.json(order);
    if(url.pathname.endsWith("/order_tracking_orders")) return Response.json({
      order_id:order.id,access_nonce:nonce,link_expires_at:expires(),is_test:true,
    });
    if(url.pathname.endsWith("/order_tracking_shipments")) return Response.json([shipment()],{headers:{"content-range":"0-0/1"}});
    throw new Error("Unexpected request");
  },async()=>{
    const response=await readTracking(new Request("https://example.invalid/status",{headers:{
      cookie:`${orderCookieName(number)}=${createOrderCapability(number)}`,
    }}),number);
    expect(response.status).toBe(200);
    const text=JSON.stringify(await response.json());
    expect(text).toContain("987654");
    expect(text).not.toMatch(/access_nonce|is_test|buyer_email|private@example|buyer_id/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
test("buyer API with a valid link hides an assigned code until the physical deposit",async()=>{
  let state: "preparing"|"ready" = "preparing";
  await backend(url=>{
    if(url.pathname.endsWith("/orders"))return Response.json(order);
    if(url.pathname.endsWith("/order_tracking_orders"))return Response.json({
      order_id:order.id,access_nonce:nonce,link_expires_at:expires(),is_test:true,
    });
    if(url.pathname.endsWith("/order_tracking_shipments"))return Response.json([{
      ...shipment(),state,ready_at:state==="ready"?shipment().ready_at:null,
      collect_by:state==="ready"?expires():null,
    }],{headers:{"content-range":"0-0/1"}});
    throw new Error("Unexpected call");
  },async()=>{
    const req=()=>new Request("https://example.invalid/status",{headers:{
      cookie:`${orderCookieName(number)}=${createOrderCapability(number)}`,
    }});
    const before=await readTracking(req(),number);
    expect(before.status).toBe(200);
    expect(JSON.stringify(await before.json())).not.toContain("987654");
    state="ready";
    const after=await readTracking(req(),number);
    expect(JSON.stringify(await after.json())).toContain("987654");
  });
});
test("merchant management API reveals only its own assigned code before deposit",async()=>{
  await backend(url=>{
    if(url.pathname==="/auth/v1/user")return Response.json({id:"seller-user",app_metadata:{}});
    if(url.pathname.endsWith("/sellers"))return Response.json([{id:"seller-a"}]);
    if(url.pathname.endsWith("/order_tracking_shipments")){
      expect(url.searchParams.get("seller_id")).toContain("seller-a");
      return Response.json([{...shipment(),state:"preparing",ready_at:null,collect_by:null}]);
    }
    if(url.pathname.endsWith("/orders"))return Response.json([order]);
    if(url.pathname.endsWith("/order_tracking_events"))return Response.json([]);
    throw new Error("Unexpected call");
  },async()=>{
    const response=await manageRead(new Request("https://example.invalid/manage",{headers:{authorization:"Bearer fixture"}}));
    expect(response.status).toBe(200);
    const data=await response.json();
    expect(data.admin).toBe(false);
    expect(data.orders[0].shipments[0].lockerCode).toBe("987654");
    expect(JSON.stringify(data)).not.toContain("private@example.invalid");
  });
});
test("merchant cannot assign a code by forging admin body fields or user metadata",async()=>{
  let writes=0;
  await backend((url,init)=>{
    if(url.pathname==="/auth/v1/user")return Response.json({id:"seller-user",app_metadata:{},user_metadata:{is_super_admin:true}});
    if(url.pathname.endsWith("/sellers"))return Response.json([{id:"seller-a"}]);
    if(init.method==="POST")writes++;
    throw new Error("No parcel lookup or RPC permitted");
  },async()=>{
    const req=request("/manage",{action:"assign_code",shipmentId:shipment().id,revision:1,lockerCode:"004821",admin:true});
    req.headers.set("authorization","Bearer fixture");
    const response=await manage(req);
    expect(response.status).toBe(403);
    expect(writes).toBe(0);
  });
});
test("disabled sender does not access DB or providers", async () => {
  await backend(()=>{throw new Error("Disabled");},async()=>{
    expect(await processTrackingNotifications(createClient("https://example.invalid","nonfunctional"))).toEqual({enabled:false,processed:0});
  });
});
test("printing a label is read-only, stable and never releases a collection PIN",async()=>{
  await backend((url,init)=>{
    expect(init.method??"GET").toBe("GET");
    if(url.pathname==="/auth/v1/user")return Response.json({id:"admin",app_metadata:{is_super_admin:true}});
    if(url.pathname.endsWith("/order_tracking_shipments"))return Response.json({
      ...shipment(),state:"preparing",updated_at:new Date().toISOString(),
    });
    if(url.pathname.endsWith("/orders"))return Response.json({
      order_number:number,payment_status:"paid",buyer_name:"Fixture buyer",buyer_phone:"nonfunctional",
    });
    if(url.pathname.endsWith("/sellers"))return Response.json({
      name:"Fixture seller",home_locker_ids:["brivibas"],location:"Fixture",
    });
    throw new Error("No writes or other reads allowed");
  },async()=>{
    const req=()=>new Request("https://example.invalid/label",{
      method:"POST",headers:{origin:"https://example.invalid",authorization:"Bearer fixture","content-type":"application/json"},
      body:JSON.stringify({shipmentId:shipment().id,size:"M"}),
    });
    const a=await label(req()),b=await label(req());
    expect(a.status).toBe(200);expect(b.status).toBe(200);
    const first=await a.json(),second=await b.json();
    expect(first.statusUnchanged).toBe(true);
    expect(first.label.shipmentNumber).toBe(second.label.shipmentNumber);
    expect(first.label).not.toHaveProperty("lockerCode");
    expect(JSON.stringify(first)).not.toContain("987654");
  });
});
test("label endpoint denies another producer before reading recipient details",async()=>{
  let recipientReads=0;
  await backend(url=>{
    if(url.pathname==="/auth/v1/user")return Response.json({id:"seller-user",app_metadata:{}});
    if(url.pathname.endsWith("/sellers"))return Response.json([{id:"own-seller"}]);
    if(url.pathname.endsWith("/order_tracking_shipments"))return Response.json({...shipment(),seller_id:"another-seller"});
    recipientReads++;throw new Error("Recipient read forbidden");
  },async()=>{
    const response=await label(new Request("https://example.invalid/label",{
      method:"POST",headers:{origin:"https://example.invalid",authorization:"Bearer fixture","content-type":"application/json"},
      body:JSON.stringify({shipmentId:shipment().id,size:"M"}),
    }));
    expect(response.status).toBe(403);expect(recipientReads).toBe(0);
  });
});
test("private tracking page response has enforcing CSP, no-referrer and noindex", async () => {
  const headers=await config.headers!();
  const tracking=headers.find(h=>h.source==="/pasutijums/:path*")!.headers;
  expect(tracking).toContainEqual({key:"Referrer-Policy",value:"no-referrer"});
  expect(tracking).toContainEqual({key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"});
  const csp=tracking.find(h=>h.key==="Content-Security-Policy")!.value;
  expect(csp).not.toMatch(/google|vercel|unsafe-eval/);
  expect(csp).toContain("frame-ancestors 'none'");
});
