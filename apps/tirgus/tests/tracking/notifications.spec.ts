import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { processTrackingNotifications } from "../../lib/order-tracking-notifications";

for (const scenario of ["accepted","provider_failure","test_order","collected_reminder","collected_all_ready",
  "confirmed_seller_paid","expired_all_ready","stale_promise","test_buyer_email","test_seller_email","test_unlisted_email"]) {
  test(`tracking notification: ${scenario}`, async () => {
    const original = globalThis.fetch;
    const prior = { enabled: process.env.ORDER_TRACKING_NOTIFICATIONS_ENABLED,
      key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM,
      test: process.env.ORDER_TRACKING_TEST_EMAILS, recipients: process.env.ORDER_TRACKING_TEST_RECIPIENTS };
    process.env.ORDER_TRACKING_NOTIFICATIONS_ENABLED = "true";
    process.env.RESEND_API_KEY = "nonfunctional-resend-fixture";
    process.env.EMAIL_FROM = "fixture@example.invalid";
    if (scenario.startsWith("test_") && scenario !== "test_order") {
      process.env.ORDER_TRACKING_TEST_EMAILS = "true";
      process.env.ORDER_TRACKING_TEST_RECIPIENTS = scenario === "test_unlisted_email" ? "other@example.invalid" : "fixture@example.invalid";
    }
    const kinds: Record<string,string> = { collected_reminder: "seller_reminder", collected_all_ready: "all_ready",
      confirmed_seller_paid: "seller_paid", expired_all_ready: "all_ready", stale_promise: "promise",
      test_seller_email: "seller_paid" };
    const kind = kinds[scenario] ?? "ready";
    const calls: { key: string | null; body: Record<string, unknown> }[] = [];
    let claimed = false;
    let outcome = "";
    globalThis.fetch = async (input,init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === "https://api.resend.com") {
        calls.push({ key: new Headers(init?.headers).get("idempotency-key"), body: JSON.parse(String(init?.body)) });
        return scenario === "provider_failure" ? Response.json({message:"fixture failure"},{status:500})
          : Response.json({id:"provider-fixture"});
      }
      if (url.origin !== "https://example.invalid") throw new Error("No external services permitted");
      const name = url.pathname.split("/").pop();
      if (name === "order_tracking_reminders") return Response.json(0);
      if (name === "order_tracking_claim_job") {
        if(claimed) return Response.json(null);
        claimed = true;
        return Response.json({ id:"job",event_id:"event",audience:kind==="seller_paid"?"seller":"buyer",channel:"email",claim_token:"claim" });
      }
      if (name === "order_tracking_finish_job") {
        outcome = JSON.parse(String(init?.body)).p_result; return Response.json(null);
      }
      if (name === "order_tracking_events") return Response.json({ order_id:"order",
        shipment_id:kind==="all_ready"||kind==="seller_paid"?null:"shipment",kind,details:{revision:1} });
      if (name === "orders") return Response.json({ id:"order",order_number:"TRG-FIXTURE",payment_status:"paid",
        buyer_email:"fixture@example.invalid",buyer_phone:null,buyer_id:null });
      if (name === "order_tracking_orders") return Response.json({ order_id:"order",
        access_nonce:"11111111-1111-4111-8111-111111111111",link_expires_at:new Date(Date.now()+86400000).toISOString(),
        is_test:scenario.startsWith("test_") });
      if (name === "sellers") return Response.json({email:"fixture@example.invalid",user_id:null});
      if (name === "order_tracking_shipments") {
        const s = { state:scenario.startsWith("collected")?"collected":scenario==="confirmed_seller_paid"?"preparing":
          scenario==="test_seller_email"?"awaiting_confirmation":"ready",
          revision:2,seller_name:"Producer",promised_ready_at:new Date(Date.now()+3600000).toISOString(),
          collect_by:new Date(Date.now()+(scenario==="expired_all_ready"?-1:1)*3600000).toISOString(),
          method:"locker",confirmed_at:new Date(Date.now()-7200000).toISOString(),
          ready_at:new Date(Date.now()-3600000).toISOString(),
          locker_code_assigned_at:new Date(Date.now()-5400000).toISOString(),
          locker_code_assigned_by:"10000000-0000-4000-8000-000000000001",
          locker_code:"TOP-SECRET-PIN",destination:{locker_name:"Fixture"},issue:null };
        return Response.json(url.searchParams.get("select")==="state,collect_by,issue"?[s]:s);
      }
      throw new Error(`Unexpected dummy request ${name}`);
    };
    try {
      expect(await processTrackingNotifications(createClient("https://example.invalid","nonfunctional"),1)).toMatchObject({processed:1});
      if (["accepted","provider_failure","test_buyer_email","test_seller_email"].includes(scenario)) {
        expect(calls).toHaveLength(1); expect(calls[0].key).toBe("tracking/job");
        const html=String(calls[0].body.html);
        expect(html).toContain(scenario==="test_seller_email"?"/dashboard/piegades":"#access=");
        expect(html).not.toContain("TOP-SECRET-PIN");
        expect(outcome).toBe(scenario==="provider_failure"?"review":"accepted");
      } else { expect(calls).toEqual([]); expect(outcome).toBe("not_applicable"); }
    } finally {
      globalThis.fetch=original;
      for (const [key,value] of Object.entries({
        ORDER_TRACKING_NOTIFICATIONS_ENABLED:prior.enabled,RESEND_API_KEY:prior.key,EMAIL_FROM:prior.from,
        ORDER_TRACKING_TEST_EMAILS:prior.test,ORDER_TRACKING_TEST_RECIPIENTS:prior.recipients,
      })) { if(value===undefined) delete process.env[key]; else process.env[key]=value; }
    }
  });
}
