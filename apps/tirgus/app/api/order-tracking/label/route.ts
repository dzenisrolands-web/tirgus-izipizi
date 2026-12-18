import { sameTrackingOrigin, trackingSchemaReady } from "@/lib/order-tracking-access";
import { trackingActor, trackingBody, trackingJson } from "@/lib/order-tracking-server";
import { getOpenLocker } from "@/lib/locker-policy";
import type { LabelData, ShipmentSize } from "@/lib/shipping";

/** Read-only manifest generation: no reservation, status transition or PIN release. */
export async function POST(req: Request) {
  if (!trackingSchemaReady()) return trackingJson({ error: "Izsekošana nav ieslēgta." }, 404);
  if (!sameTrackingOrigin(req)) return trackingJson({ error: "Forbidden" }, 403);
  try {
    const ctx = await trackingActor(req);
    if (!ctx) return trackingJson({ error: "Unauthorized" }, 401);
    const body = await trackingBody(req);
    if (typeof body.shipmentId !== "string" || !/^[a-f0-9-]{36}$/i.test(body.shipmentId)
      || !["M","L","XL"].includes(String(body.size))) return trackingJson({ error: "Norādi sūtījumu un izmēru." }, 400);
    const parcel = await ctx.db.from("order_tracking_shipments")
      .select("id,order_id,seller_id,state,method,destination,updated_at").eq("id",body.shipmentId).maybeSingle();
    if (parcel.error) throw parcel.error;
    const s = parcel.data;
    if (!s || (!ctx.admin && !ctx.sellerIds.includes(s.seller_id))) return trackingJson({ error: "Forbidden" }, 403);
    if (["awaiting_confirmation","cancelled","collected"].includes(s.state)) return trackingJson({ error: "Sūtījums nav sagatavojams." }, 409);
    const order = await ctx.db.from("orders").select("order_number,payment_status,buyer_name,buyer_phone").eq("id",s.order_id).single();
    if (order.error || !order.data) throw new Error("Order unavailable");
    if (order.data.payment_status !== "paid") return trackingJson({ error: "Vajadzīga apstiprināta apmaksa." }, 409);
    const producer = await ctx.db.from("sellers").select("name,farm_name,location,home_locker_ids").eq("id",s.seller_id).single();
    if (producer.error || !producer.data) throw new Error("Seller unavailable");
    const home = producer.data.home_locker_ids;
    const from = body.fromLockerId ? getOpenLocker(body.fromLockerId) : undefined;
    if (body.fromLockerId && (!from || !Array.isArray(home) || !home.includes(from.id))) {
      return trackingJson({ error: "Izvēlies ražotāja profilā norādītu nodošanas pakomātu." }, 400);
    }
    if (s.method === "locker" && !getOpenLocker(s.destination?.locker_id)) return trackingJson({ error: "Saņemšanas pakomāts nav aktīvs." }, 409);
    const label: LabelData = {
      shipmentNumber: `TRK-${s.id}`, orderNumber: order.data.order_number,
      senderName: producer.data.farm_name || producer.data.name, senderPhone: "", senderAddress: producer.data.location ?? "",
      recipientName: order.data.buyer_name ?? "", recipientPhone: order.data.buyer_phone ?? "",
      deliveryType: s.method === "locker" ? "locker" : "courier",
      fromLockerName: from?.name, fromLockerAddress: from?.address, fromLockerCity: from?.city,
      toLockerName: s.destination?.locker_name, toLockerAddress: s.destination?.locker_address, toLockerCity: s.destination?.locker_city,
      courierAddress: s.destination?.address, courierCity: s.destination?.city,
      size: body.size as ShipmentSize, tempMode: body.size === "L" ? "−18 °C" : "+2…+6 °C", createdAt: s.updated_at,
      trackingHint: "Iekšēja sūtījuma atsauce. Izsekošana privātajā pasūtījuma saitē.",
    };
    return trackingJson({ ok: true, label, statusUnchanged: true });
  } catch { return trackingJson({ error: "Pavaddokumentu neizdevās sagatavot." }, 503); }
}
