export type TrackingState = "awaiting_confirmation" | "preparing" | "handed_over" | "ready" | "collected" | "cancelled";
export const trackingLabels: Record<TrackingState, string> = {
  awaiting_confirmation: "Gaida ražotāja apstiprinājumu", preparing: "Tiek gatavots",
  handed_over: "Nodots piegādei", ready: "Gatavs saņemšanai", collected: "Saņemts", cancelled: "Atcelts",
};
export type TrackingItem = { title: string; quantity: number; price: number; itemIndex: number };
export type TrackingDestination = { locker_id?: string; locker_name?: string; locker_address?: string;
  locker_city?: string; address?: string; city?: string };
export type TrackingShipment = {
  id: string; sellerId: string; sellerName: string; state: TrackingState; revision: number;
  method: "locker" | "courier" | "express"; destination: TrackingDestination; items: TrackingItem[];
  confirmedAt: string | null; promisedReadyAt: string | null; promiseVerified: boolean;
  handedOverAt: string | null; readyAt: string | null; collectedAt: string | null;
  collectBy: string | null; lockerCode: string | null; issue: string | null;
  codeAssignedAt?: string | null;
};
export type TrackingOrder = {
  orderNumber: string; paymentStatus: string; createdAt: string; paidAt: string | null;
  shipments: TrackingShipment[];
};
export function trackingSummary(shipments: TrackingShipment[], now = Date.now()) {
  const active = shipments.filter(s => s.state !== "cancelled" && s.state !== "collected");
  const ready = active.filter(s => s.state === "ready" && !!s.collectBy && Date.parse(s.collectBy) > now);
  const deadlines = ready.flatMap(s => s.collectBy ? [s.collectBy] : []).sort();
  return {
    ready: ready.length, waiting: active.length - ready.length, active: active.length,
    collected: shipments.filter(s => s.state === "collected").length,
    cancelled: shipments.filter(s => s.state === "cancelled").length,
    expired: active.filter(s => s.state === "ready" && !!s.collectBy && Date.parse(s.collectBy) <= now).length,
    earliestCollectBy: deadlines[0] ?? null,
    overdue: active.filter(s => s.state !== "ready" && s.promisedReadyAt && Date.parse(s.promisedReadyAt) < now).length,
  };
}
export function trackingHeadline(summary: ReturnType<typeof trackingSummary>): string {
  if (summary.active === 0) return summary.collected > 0 ? "Pasūtījums ir pabeigts" : "Pasūtījums atcelts";
  return `${summary.ready} no ${summary.active} atlikušajām daļām gatavas saņemšanai`;
}
export function trackingTime(value: string | null | undefined): string {
  return value ? new Intl.DateTimeFormat("lv-LV", {
    timeZone: "Europe/Riga", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value)) : "Vēl nav norādīts";
}
/** datetime-local is explicitly Riga wall time, not the user's device timezone. */
export function rigaTimeToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("Norādi datumu un laiku.");
  const naive = Date.parse(`${value}:00Z`);
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Riga", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const matches = [120, 180].map(offset => new Date(naive - offset * 60_000))
    .filter(date => Number.isFinite(date.getTime()) && formatter.format(date).replace(" ", "T") === value);
  if (matches.length !== 1) throw new Error("Šis laiks pulksteņa pārejas dēļ nav viennozīmīgs. Izvēlies citu laiku.");
  return matches[0].toISOString();
}
