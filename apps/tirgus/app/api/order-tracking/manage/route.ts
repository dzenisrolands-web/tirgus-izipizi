import { trackingSchemaReady, sameTrackingOrigin } from "@/lib/order-tracking-access";
import { trackingActor, trackingBody, trackingCommand, trackingJson, projectOrder,
  type ShipmentRow, type TrackedOrderRow } from "@/lib/order-tracking-server";
import { getOpenLocker } from "@/lib/locker-policy";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!trackingSchemaReady()) return trackingJson({ enabled: false }, 404);
  try {
    const ctx = await trackingActor(req);
    if (!ctx) return trackingJson({ error: "Unauthorized" }, 401);
    const page = Number(new URL(req.url).searchParams.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 10000) return trackingJson({ error: "Nederīga lapa." }, 400);
    let query = ctx.db.from("order_tracking_shipments").select("*")
      .order("updated_at", { ascending: false }).order("id").range(page * 100, page * 100 + 99);
    if (!ctx.admin) query = query.in("seller_id", ctx.sellerIds);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as ShipmentRow[];
    const ids = [...new Set(rows.map(s => s.order_id))];
    if (!ids.length) return trackingJson({ ok: true, admin: ctx.admin, orders: [], events: [], problems: [], hasMore: false });
    const { data: orders, error: orderError } = await ctx.db.from("orders")
      .select("id, order_number, payment_status, created_at, paid_at, items").in("id", ids);
    if (orderError) throw orderError;
    const { data: events, error: eventError } = await ctx.db.from("order_tracking_events")
      .select("id, order_id, shipment_id, kind, details, created_at").in("order_id", ids)
      .order("created_at", { ascending: false }).limit(200);
    if (eventError) throw eventError;
    let problems: unknown[] = [];
    if (ctx.admin && events?.length) {
      const res = await ctx.db.from("order_tracking_outbox").select("id, event_id, channel, state, outcome")
        .in("event_id", events.map(e => e.id)).eq("state", "review");
      if (res.error) throw res.error;
      problems = res.data ?? [];
    }
    return trackingJson({
      ok: true, admin: ctx.admin,
      orders: ((orders ?? []) as TrackedOrderRow[]).map(o => projectOrder(o, rows.filter(s => s.order_id === o.id), true)),
      events: ctx.admin ? events : (events ?? []).filter(e => rows.some(s => s.id === e.shipment_id)),
      problems, hasMore: rows.length === 100,
    });
  } catch { return trackingJson({ error: "Piegādes datus neizdevās ielādēt." }, 503); }
}
export async function POST(req: Request) {
  if (!trackingSchemaReady()) return trackingJson({ error: "Izsekošana nav ieslēgta." }, 404);
  if (!sameTrackingOrigin(req)) return trackingJson({ error: "Forbidden" }, 403);
  try {
    const ctx = await trackingActor(req);
    if (!ctx) return trackingJson({ error: "Unauthorized" }, 401);
    const body = await trackingBody(req);
    if (!ctx.admin && ["assign_code","clear_code"].includes(String(body.action))) {
      return trackingJson({ error: "Pakomāta kodu piešķir un labo tikai superadmins." }, 403);
    }
    if (typeof body.shipmentId !== "string" || !/^[a-f0-9-]{36}$/i.test(body.shipmentId)
      || !Number.isSafeInteger(body.revision) || Number(body.revision) < 0) return trackingJson({ error: "Nederīgs sūtījums." }, 400);
    let command: Record<string, unknown>;
    try { command = trackingCommand(body, ctx.admin); }
    catch (e) { return trackingJson({ error: e instanceof Error ? e.message : "Nederīga darbība." }, 400); }
    const current = await ctx.db.from("order_tracking_shipments").select("seller_id, method, destination").eq("id", body.shipmentId).maybeSingle();
    if (current.error) throw current.error;
    if (!current.data || (!ctx.admin && !ctx.sellerIds.includes(current.data.seller_id))) {
      return trackingJson({ error: "Forbidden" }, 403);
    }
    if (["ready","assign_code"].includes(String(command.action)) && !getOpenLocker(current.data.destination?.locker_id)) {
      return trackingJson({ error: "Saņemšanas pakomāts nav aktīvs. Sazinies ar administratoru." }, 409);
    }
    const { error } = await ctx.db.rpc("order_tracking_transition", {
      p_shipment_id: body.shipmentId, p_actor_id: ctx.user.id, p_revision: body.revision, p_command: command,
    });
    if (error) return trackingJson({ error: "Darbība noraidīta vai statuss mainījies. Atjauno datus un pārbaudi nosacījumus." },
      error.code === "42501" ? 403 : 409);
    return trackingJson({ ok: true });
  } catch { return trackingJson({ error: "Izmaiņas neizdevās saglabāt." }, 503); }
}
