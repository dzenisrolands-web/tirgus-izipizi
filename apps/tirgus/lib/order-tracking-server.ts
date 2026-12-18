import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasOrderCapability, userOwnsOrder, verifiedOrderUser } from "./order-access";
import { trackingCookie, trackingEnabled, trackingSchemaReady, trackingLink, verifyTrackingToken } from "./order-tracking-access";
import type { TrackingDestination, TrackingOrder, TrackingShipment, TrackingState } from "./order-tracking-model";
import { getOpenLocker } from "./locker-policy";

export const trackingHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization",
  "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive" };
export const trackingJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: trackingHeaders });
export const trackingDb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!);
export type TrackingMeta = { order_id: string; access_nonce: string; link_expires_at: string; is_test: boolean };
export type ShipmentRow = {
  id: string; order_id: string; seller_id: string; seller_name: string; state: TrackingState; revision: number;
  method: "locker" | "courier" | "express"; allocations: { itemIndex: number; quantity: number }[];
  destination: TrackingDestination; confirmed_at: string | null; promised_ready_at: string | null;
  promise_verified: boolean; handed_over_at: string | null; ready_at: string | null; collected_at: string | null;
  collect_by: string | null; locker_code: string | null; issue: string | null;
  locker_code_assigned_at: string | null; locker_code_assigned_by: string | null;
};
export type TrackedOrderRow = { id: string; order_number: string; payment_status: string; created_at: string;
  paid_at: string | null; buyer_id?: string | null; buyer_email?: string | null;
  items: { title: string; price: number; quantity: number; seller_id: string }[] };
export function projectShipment(row: ShipmentRow, order: TrackedOrderRow, manager = false): TrackingShipment {
  const assigned = !!row.locker_code_assigned_at && !!row.locker_code_assigned_by && !!row.confirmed_at;
  return {
    id: row.id, sellerId: row.seller_id, sellerName: row.seller_name, state: row.state, revision: row.revision,
    method: row.method, destination: {
      locker_id: row.destination.locker_id, locker_name: row.destination.locker_name,
      locker_address: row.destination.locker_address, locker_city: row.destination.locker_city,
      address: row.destination.address, city: row.destination.city,
    },
    items: row.allocations.map(a => {
      const item = order.items[a.itemIndex];
      if (!item || item.seller_id !== row.seller_id || a.quantity > item.quantity || a.quantity < 1) {
        throw new Error("Invalid tracking allocation");
      }
      return { itemIndex: a.itemIndex, title: item.title, quantity: a.quantity, price: item.price };
    }),
    confirmedAt: row.confirmed_at, promisedReadyAt: row.promised_ready_at, promiseVerified: row.promise_verified,
    handedOverAt: row.handed_over_at, readyAt: row.ready_at, collectedAt: row.collected_at,
    collectBy: row.collect_by,
    lockerCode: assigned && row.method === "locker" && order.payment_status === "paid" && (
      (manager && ["preparing","handed_over"].includes(row.state))
      || (row.state === "ready" && row.ready_at && row.collect_by && Date.parse(row.collect_by) > Date.now())
    ) ? row.locker_code : null,
    ...(manager ? { codeAssignedAt: row.locker_code_assigned_at } : {}),
    issue: row.issue,
  };
}
export function projectOrder(order: TrackedOrderRow, rows: ShipmentRow[], manager = false): TrackingOrder {
  return { orderNumber: order.order_number, paymentStatus: order.payment_status,
    createdAt: order.created_at, paidAt: order.paid_at, shipments: rows.map(s => projectShipment(s, order, manager)) };
}
export async function trackingMeta(db: SupabaseClient, orderId: string): Promise<TrackingMeta | null> {
  const { data, error } = await db.from("order_tracking_orders").select("order_id, access_nonce, link_expires_at, is_test")
    .eq("order_id", orderId).maybeSingle();
  if (error) throw new Error("Tracking metadata unavailable");
  return data as TrackingMeta | null;
}
export async function initializeTracking(orderId: string, orderNumber: string, db: SupabaseClient) {
  if (!trackingEnabled()) return null;
  try {
    const { data, error } = await db.rpc("order_tracking_initialize", {
      p_order_id: orderId, p_is_test: process.env.PAYSERA_MODE !== "live",
    });
    if (error || !data) throw new Error("Enrollment unavailable");
    const meta = data as TrackingMeta;
    return trackingLink(orderNumber, meta.access_nonce, meta.link_expires_at);
  } catch {
    // Never hide an already-created payable order by throwing after its insert.
    console.error("[tracking] enrollment unavailable");
    return null;
  }
}
export async function isTrackedOrder(orderId: string, db: SupabaseClient) {
  // Once enrolled, safeguards remain even if the feature switch is disabled.
  if (!trackingSchemaReady()) return false;
  return !!await trackingMeta(db, orderId);
}
export async function readTracking(req: Request, orderNumber: string, db = trackingDb()) {
  if (!/^[A-Za-z0-9-]{1,40}$/.test(orderNumber)) return trackingJson({ error: "Nederīgs pasūtījums." }, 400);
  const raw = trackingCookie(req, orderNumber);
  const claim = raw ? verifyTrackingToken(raw) : null;
  const originalCapability = hasOrderCapability(req, orderNumber);
  const user = originalCapability ? null : await verifiedOrderUser(req, db);
  if (claim && claim.orderNumber !== orderNumber) return trackingJson({ error: "Piekļuve nav apstiprināta." }, 403);
  if (!claim && !originalCapability && !user) return trackingJson({ error: "Nepieciešama drošā pasūtījuma saite." }, 403);
  const { data, error } = await db.from("orders")
    .select("id, order_number, payment_status, created_at, paid_at, buyer_id, buyer_email, items")
    .eq("order_number", orderNumber).maybeSingle();
  if (error) throw new Error("Order read unavailable");
  const order = data as TrackedOrderRow | null;
  if (!order || (!claim && !originalCapability && !userOwnsOrder(user, order))) {
    return trackingJson({ error: "Piekļuve nav apstiprināta." }, 403);
  }
  const meta = await trackingMeta(db, order.id);
  if (!meta) return trackingJson({ error: "Šim pasūtījumam jaunā izsekošana nav ieslēgta.", legacy: true }, 404);
  const validLink = claim && claim.nonce === meta.access_nonce
    && claim.expiresAt === Math.floor(Date.parse(meta.link_expires_at) / 1000);
  if (!validLink && !originalCapability && !userOwnsOrder(user, order)) {
    return trackingJson({ error: "Saite ir atsaukta vai beigusies." }, 403);
  }
  const rows: ShipmentRow[] = [];
  let expected: number | null = null;
  for (let from = 0; from < 10000; from += 200) {
    const { data, count, error: rowsError } = await db.from("order_tracking_shipments").select("*", { count: "exact" })
      .eq("order_id", order.id).order("id").range(from, from + 199);
    if (rowsError || !data || !Number.isSafeInteger(count) || count! < 1 || (expected !== null && count !== expected)) {
      throw new Error("Shipments unavailable");
    }
    expected = count;
    rows.push(...data as ShipmentRow[]);
    if (rows.length === count) return trackingJson({ ok: true, order: projectOrder(order, rows) });
    if (data.length !== 200) break;
  }
  throw new Error("Incomplete shipment projection");
}
export async function trackingActor(req: Request, db = trackingDb()) {
  const user = await verifiedOrderUser(req, db);
  if (!user) return null;
  if (user.app_metadata?.is_super_admin === true) return { user, db, admin: true, sellerIds: [] as string[] };
  const { data, error } = await db.from("sellers").select("id").eq("user_id", user.id);
  if (error) throw new Error("Seller unavailable");
  return data?.length ? { user, db, admin: false, sellerIds: data.map(s => String(s.id)) } : null;
}
export async function trackingBody(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > 8192) throw new Error("Oversized request");
  const reader = req.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.length; if (bytes > 8192) { await reader.cancel(); throw new Error("Oversized request"); }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid body");
    return data;
  } finally { reader.releaseLock(); }
}
export function trackingCommand(body: Record<string, unknown>, admin: boolean) {
  const action = body.action;
  if (typeof action !== "string" || !["confirm","promise","assign_code","clear_code","handover","ready","collect","deliver","issue","cancel","move","split","revoke_link"].includes(action)) {
    throw new Error("Nederīga darbība.");
  }
  if (!admin && ["assign_code","clear_code","deliver","cancel","move","revoke_link"].includes(action)) throw new Error("Darbība pieejama administratoram.");
  const command: Record<string, unknown> = { action };
  if (["confirm","promise"].includes(action)) {
    if (typeof body.promisedReadyAt !== "string" || !/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(body.promisedReadyAt)
      || !Number.isFinite(Date.parse(body.promisedReadyAt))) throw new Error("Norādi solīto laiku.");
    command.promisedReadyAt = new Date(body.promisedReadyAt).toISOString();
  }
  if (typeof body.reason === "string") command.reason = body.reason.trim().slice(0, 500);
  if (["promise","issue","cancel","move","clear_code"].includes(action) && !command.reason) throw new Error("Norādi iemeslu.");
  if (action === "assign_code") {
    if (typeof body.lockerCode !== "string" || !/^[A-Za-z0-9-]{4,32}$/.test(body.lockerCode.trim())) {
      throw new Error("Ievadi īstajā rezervāciju sistēmā manuāli iegūto pakomāta kodu.");
    }
    command.lockerCode = body.lockerCode.trim();
  }
  if (action === "ready") {
    if (body.lockerCode !== undefined) throw new Error("Pakomāta kodu atsevišķi piešķir tikai superadmins.");
    if (body.atDestination !== true || typeof body.collectBy !== "string"
      || !/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(body.collectBy)
      || !Number.isFinite(Date.parse(body.collectBy))) throw new Error("Apstiprini galamērķi un saņemšanas termiņu.");
    Object.assign(command, { atDestination: true, collectBy: new Date(body.collectBy).toISOString() });
  }
  if (action === "move") {
    const locker = getOpenLocker(body.lockerId);
    if (!locker || body.buyerConsented !== true) throw new Error("Vajadzīga pircēja piekrišana un atvērts pakomāts.");
    Object.assign(command, { buyerConsented: true, destination: {
      locker_id: locker.id, locker_name: locker.name, locker_address: locker.address, locker_city: locker.city,
    } });
  }
  if (action === "split") {
    if (!Array.isArray(body.allocations) || !body.allocations.length || body.allocations.length > 100
      || body.allocations.some(a => !a || !Number.isSafeInteger(a.itemIndex) || a.itemIndex < 0
        || !Number.isSafeInteger(a.quantity) || a.quantity < 1)) throw new Error("Nederīgs sūtījuma sadalījums.");
    command.allocations = body.allocations.map(a => ({ itemIndex: a.itemIndex, quantity: a.quantity }));
  }
  return command;
}
