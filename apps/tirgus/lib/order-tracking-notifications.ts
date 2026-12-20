import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, brandedEmailLayout } from "./email";
import { sendPushToSubscriptions } from "./push";
import { sendSms } from "./sms";
import { trackingLink, trackingSchemaReady } from "./order-tracking-access";
import { trackingMeta } from "./order-tracking-server";
import { trackingTime } from "./order-tracking-model";

type Job = { id: string; event_id: string; audience: string; channel: "email" | "push" | "sms"; claim_token: string };
export type TrackingNotificationSenders = {
  email: typeof sendEmail;
  push: typeof sendPushToSubscriptions;
  sms: typeof sendSms;
};
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const messages: Record<string, string> = {
  created: "Pasūtījums saņemts — seko tā statusam", paid: "Pasūtījums apmaksāts",
  seller_paid: "Jauns apmaksāts pasūtījums — norādi gatavības laiku",
  confirm: "Ražotājs apstiprināja savu pasūtījuma daļu", promise: "Precizēts solītais gatavības laiks",
  assign_code: "Superadmins manuāli piešķīra pakomāta kodu — atver piegāžu plānu",
  clear_code: "Superadmins noņēma sūtījuma pakomāta kodu — nepieciešama precizēšana",
  handover: "Pasūtījuma daļa nodota piegādei — vēl nav gatava saņemšanai",
  ready: "Pasūtījuma daļa ir klienta pakomātā", collect: "Pasūtījuma daļa saņemta",
  deliver: "Pasūtījuma daļa piegādāta uz adresi", all_ready: "Visas atlikušās pasūtījuma daļas ir gatavas",
  issue: "Informācija par pasūtījuma piegādi", cancel: "Pasūtījuma daļa atcelta — pārbaudi informāciju",
  move: "Saskaņota saņemšanas pakomāta maiņa", split: "Precizēts pasūtījuma iepakojumu sadalījums",
  seller_reminder: "Pasūtījuma daļa gaida tavu apstiprinājumu", late: "Solītais piegādes laiks ir pagājis",
  collection_due: "Tuvojas vai beidzies saņemšanas termiņš", link_requested: "Tava pasūtījuma statusa saite",
};
export async function processTrackingNotifications(
  db: SupabaseClient, limit = 20,
  senders: TrackingNotificationSenders = { email: sendEmail, push: sendPushToSubscriptions, sms: sendSms },
) {
  if (!trackingSchemaReady() || process.env.ORDER_TRACKING_NOTIFICATIONS_ENABLED !== "true") return { enabled: false, processed: 0 };
  const reminder = await db.rpc("order_tracking_reminders");
  if (reminder.error) throw new Error("Tracking reminder scheduling failed");
  let processed = 0;
  for (let i = 0; i < Math.min(limit, 50); i++) {
    const claim = await db.rpc("order_tracking_claim_job");
    if (claim.error) throw new Error("Tracking notification claim failed");
    if (!claim.data) break;
    const job = claim.data as Job;
    let result: "accepted" | "retry" | "review" | "not_applicable" = "review";
    let providerId: string | null = null;
    try {
      const eventRes = await db.from("order_tracking_events").select("order_id, shipment_id, kind, details").eq("id", job.event_id).single();
      if (eventRes.error || !eventRes.data) throw new Error("Event unavailable");
      const event = eventRes.data;
      const orderRes = await db.from("orders").select("id, order_number, payment_status, buyer_email, buyer_phone, buyer_id")
        .eq("id", event.order_id).single();
      if (orderRes.error || !orderRes.data) throw new Error("Order unavailable");
      const order = orderRes.data;
      const meta = await trackingMeta(db, order.id);
      if (!meta) throw new Error("Metadata unavailable");
      const controlledTestEmail = process.env.ORDER_TRACKING_TEST_EMAILS === "true" && job.channel === "email";
      if (order.payment_status !== "paid" && !["created", "link_requested"].includes(event.kind)) {
        // Recheck current payment state before delivering a previously queued event.
        result = "not_applicable";
      } else if (meta.is_test && !controlledTestEmail) {
        // Real test deliveries require an explicit recipient allowlist.
        result = "not_applicable";
      } else {
        const shipmentRes = event.shipment_id ? await db.from("order_tracking_shipments")
          .select("state, revision, method, seller_name, confirmed_at, ready_at, promised_ready_at, collect_by, locker_code, locker_code_assigned_at, locker_code_assigned_by, destination")
          .eq("id", event.shipment_id).single() : null;
        if (shipmentRes?.error) throw new Error("Shipment unavailable");
        const shipment = shipmentRes?.data;
        if (["ready", "collection_due"].includes(event.kind) && (!shipment
          || shipment.method !== "locker" || !shipment.locker_code || !shipment.locker_code_assigned_by
          || !Number.isFinite(Date.parse(shipment.confirmed_at))
          || !Number.isFinite(Date.parse(shipment.ready_at))
          || !Number.isFinite(Date.parse(shipment.locker_code_assigned_at))
          || !Number.isFinite(Date.parse(shipment.collect_by)))) {
          throw new Error("Pickup metadata requires operator review");
        }
        let stale = !!shipment && (
          (["confirm","promise","handover","late"].includes(event.kind) && ["ready","collected","cancelled"].includes(shipment.state))
          || (["ready","collection_due"].includes(event.kind) && shipment.state !== "ready")
          || (event.details?.revision && shipment.revision > event.details.revision && event.kind === "promise")
          || (event.kind === "seller_reminder" && shipment.state !== "awaiting_confirmation")
          || (event.kind === "late" && Date.parse(shipment.promised_ready_at) > Date.now())
          || (event.kind === "assign_code" && (!shipment.locker_code || ["ready","collected","cancelled"].includes(shipment.state)
            || shipment.revision > event.details?.revision))
          || (event.kind === "clear_code" && (shipment.locker_code || ["collected","cancelled"].includes(shipment.state)))
        );
        if (event.kind === "seller_paid" || event.kind === "all_ready") {
          let query = db.from("order_tracking_shipments").select("state,collect_by,issue").eq("order_id",order.id);
          if (event.kind === "seller_paid") query = query.eq("seller_id",job.audience);
          const current = await query;
          if (current.error || !current.data?.length) throw new Error("Current fulfillment unavailable");
          if (event.kind === "seller_paid") stale = !current.data.some(s => s.state === "awaiting_confirmation");
          else {
            const active = current.data.filter(s => !["collected","cancelled"].includes(s.state));
            stale = !active.length || active.some(s => s.state !== "ready" || s.issue
              || !s.collect_by || Date.parse(s.collect_by) <= Date.now());
          }
        }
        if (stale || (event.kind === "ready" && shipment?.collect_by && Date.parse(shipment.collect_by) <= Date.now())
          || (event.kind === "created" && order.payment_status === "paid")) result = "not_applicable";
        else {
          let email = order.buyer_email as string | null;
          let userId = order.buyer_id as string | null;
          let link = trackingLink(order.order_number, meta.access_nonce, meta.link_expires_at);
          if (job.audience !== "buyer") {
            const seller = await db.from("sellers").select("email,user_id").eq("id", job.audience).single();
            if (seller.error || !seller.data) throw new Error("Recipient unavailable");
            email = seller.data.email; userId = seller.data.user_id;
            link = `${new URL(link).origin}/dashboard/piegades`;
          }
          const testRecipientAllowed = !meta.is_test || (email && (process.env.ORDER_TRACKING_TEST_RECIPIENTS ?? "")
            .split(",").map(value => value.trim().toLowerCase()).includes(email.toLowerCase()));
          const title = messages[event.kind] ?? "Pasūtījuma statusa izmaiņas";
          // No PIN or bearer token in push previews or logs.
          const text = `${order.order_number}: ${title}. ${shipment?.seller_name ?? ""}`.trim();
          if (job.channel === "email") {
            if (!email || !testRecipientAllowed) result = "not_applicable";
            else if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) result = "retry";
            else {
              const promise = shipment?.promised_ready_at ? `<p>Solīts gatavs: ${escape(trackingTime(shipment.promised_ready_at))} (Rīgas laiks)</p>` : "";
              const destination = shipment?.destination?.locker_name ? `<p>Saņemšanas pakomāts: ${escape(shipment.destination.locker_name)}</p>` : "";
              const deadline = shipment?.state === "ready" ? `<p>Saņem līdz ${escape(trackingTime(shipment.collect_by))} (Rīgas laiks). Gaidot citas daļas, nepalaid garām šo termiņu.</p>` : "";
              const response = await senders.email({
                to: email, subject: `${title} — ${order.order_number}`, idempotencyKey: `tracking/${job.id}`,
                html: brandedEmailLayout(`<h1>${escape(title)}</h1><p>${escape(text)}</p>${promise}${destination}${deadline}<p><a href="${escape(link)}">Atvērt pasūtījuma statusu</a></p>`),
              });
              result = response.ok ? "accepted" : "review";
              if (response.ok) providerId = response.id;
            }
          } else if (job.channel === "push") {
            if (!userId) result = "not_applicable";
            else {
              const subs = await db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId);
              if (subs.error) throw new Error("Push subscriptions unavailable");
              if (!subs.data?.length) result = "not_applicable";
              else if (!process.env.VAPID_PRIVATE_KEY) result = "retry";
              else {
                const sent = await senders.push(subs.data, {
                  title, body: text, tag: `order_tracking_${job.event_id}`,
                  url: job.audience === "buyer" ? `/pasutijums/${order.order_number}` : "/dashboard/piegades",
                });
                result = sent.failed ? "review" : "accepted";
              }
            }
          } else {
            if (!order.buyer_phone || !shipment?.locker_code || job.audience !== "buyer") result = "not_applicable";
            else if (!process.env.ESTERIA_API_KEY) result = "retry";
            else {
              const expired = Date.parse(shipment.collect_by) <= Date.now();
              const sent = await senders.sms(order.buyer_phone, expired
                ? `${order.order_number}. Sanemsanas termins beidzies. Pirms brauksanas sazinies ar tirgus@izipizi.lv.`
                : `${order.order_number}. ${shipment.destination?.locker_name ?? ""}. PIN ${shipment.locker_code}. Sanem lidz ${trackingTime(shipment.collect_by)}.`);
              result = sent.ok ? "accepted" : "review";
              if (sent.ok) providerId = sent.messageId ?? null;
            }
          }
        }
      }
    } catch {
      // Ambiguous external outcomes require operator review, not blind duplicates.
      result = "review";
    }
    const finish = await db.rpc("order_tracking_finish_job", {
      p_id: job.id, p_claim: job.claim_token, p_result: result, p_provider_id: providerId,
    });
    if (finish.error) throw new Error("Tracking notification completion unavailable");
    processed++;
  }
  return { enabled: true, processed };
}
