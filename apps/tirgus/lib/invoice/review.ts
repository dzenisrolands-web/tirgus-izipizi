import type { SupabaseClient } from "@supabase/supabase-js";
import { COURIER_FEE, vatAmountFromInclusive } from "@/lib/commission";
import { sendPushToSubscriptions } from "@/lib/push";
import { needsReconsent } from "@/lib/legal/self-billing";
import { assessHistoricalLine, historicalItems, historicalSellerKey, orderAllocationBlocker, type HistoricalInvoiceItem } from "./historical-lines";
import { uuidReference } from "./references";
import { periodForDate, type Period } from "./period";

export class ReviewError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function reviewPeriod(value: unknown, now = new Date()): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-(01|16)$/.test(value)) throw new ReviewError("Nederīgs periods.");
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value
    || periodForDate(date).end >= now) throw new ReviewError("Jāizvēlas noslēgts periods.");
  return value;
}
type Seller = {
  id: string; name: string; user_id: string | null; legal_name: string | null; bank_iban: string | null;
  self_billing_agreed: boolean; self_billing_agreement_version: string | null; delivery_mode: string | null;
};
type SourceOrder = {
  id: string; order_number: string | null; paid_at: string; items: unknown;
  total_cents: number | null; total_amount: number | null; delivery_fee: number | null; promo_discount_cents: number | null;
};
export type ReviewEdit = { key: string; reason: string; sourceItem?: unknown; changes: Partial<Pick<HistoricalInvoiceItem,
  "seller_id" | "listing_id" | "title" | "price" | "quantity" | "vat_rate" | "unit">> };
export type ReviewSnapshot = {
  sourceVersion: string; revision: number; edits: ReviewEdit[];
  source: { orders: SourceOrder[]; sellers: Seller[]; listings: { id: string; vat_rate: number }[];
    invoices: { id: string; seller_id: string | null; order_ids: string[] }[] };
  holds: { line_key: string; rejected: boolean; reason: string; source_item?: unknown }[];
  audit: { id: number; action: string; reason: string; created_at: string; actor_id: string | null;
    before_value: unknown; after_value: unknown }[];
};
export async function reviewSnapshot(db: SupabaseClient, period: string): Promise<ReviewSnapshot> {
  const { data, error } = await db.rpc("invoice_review_snapshot", { p_period: period });
  if (error) throw new ReviewError("Pārskatīšanas shēma nav gatava vai datus neizdevās nolasīt.", 503);
  if (!data || !Array.isArray(data.source?.orders) || !Array.isArray(data.source?.sellers)
    || !Array.isArray(data.source?.listings) || !Array.isArray(data.source?.invoices)
    || !Array.isArray(data.edits) || !Array.isArray(data.holds) || !Array.isArray(data.audit)
    || !Number.isSafeInteger(data.revision) || typeof data.sourceVersion !== "string") {
    throw new ReviewError("Nepilnīgi pārskatīšanas dati.", 503);
  }
  return data;
}
const editable = new Set(["seller_id", "listing_id", "title", "price", "quantity", "vat_rate", "unit"]);
const moneyFields = ["line_gross_cents", "commission_net_cents", "commission_vat_cents", "commission_cents", "net_cents"] as const;
const rawItem = (items: unknown, index: number): unknown => Array.isArray(items) && items.length ? items[index] : items;
const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
};
function reason(value: unknown): string {
  if (typeof value !== "string" || value.trim().length < 3 || value.length > 2000) throw new ReviewError("Norādi pamatojumu (3–2000 zīmes).");
  return value.trim();
}
export function validateReviewEdits(value: unknown, snapshot: ReviewSnapshot): ReviewEdit[] {
  if (!Array.isArray(value) || value.length > 5000) throw new ReviewError("Nederīgi labojumi.");
  const source = new Map<string, { item: HistoricalInvoiceItem; order: SourceOrder }>(snapshot.source.orders.flatMap(order =>
    historicalItems(order.items).map((item, index) => [`${order.id}:${index}`, { item, order }] as const)));
  const frozenOrders = new Set(snapshot.source.invoices.flatMap(invoice => invoice.order_ids));
  const seen = new Set<string>();
  const validated = value.map(raw => {
    if (!raw || typeof raw !== "object" || Object.keys(raw).some(key => !["key", "reason", "changes"].includes(key))
      || typeof raw.key !== "string" || seen.has(raw.key) || !source.has(raw.key)
      || !raw.changes || typeof raw.changes !== "object" || Array.isArray(raw.changes)) throw new ReviewError("Nederīga vai atkārtota pozīcija.");
    seen.add(raw.key);
    const { item, order } = source.get(raw.key)!;
    // An unchanged saved correction may remain after another seller was invoiced.
    const saved = snapshot.edits.find(edit => edit.key === raw.key);
    if (frozenOrders.has(order.id) && (!saved || stable({ key: saved.key, reason: saved.reason, changes: saved.changes }) !== stable(raw))) {
      throw new ReviewError("Pasūtījumam jau ir rēķins; tā labojumus mainīt nedrīkst.");
    }
    const changes = raw.changes as ReviewEdit["changes"];
    if (!Object.keys(changes).length || Object.keys(changes).some(key => !editable.has(key))) throw new ReviewError("Neatļauti labošanas lauki.");
    if ("seller_id" in changes && !uuidReference(changes.seller_id)) throw new ReviewError("Izvēlies derīgu ražotāju.");
    if ("seller_id" in changes && changes.seller_id !== item.seller_id
      && snapshot.source.invoices.some(invoice => invoice.seller_id === changes.seller_id)) {
      throw new ReviewError("Izvēlētajam ražotājam šajā periodā jau ir rēķins; pārdali automātiski veikt nedrīkst.");
    }
    if ("listing_id" in changes && !uuidReference(changes.listing_id)) throw new ReviewError("Nederīga preces atsauce.");
    for (const field of ["price", "quantity"] as const) {
      if (field in changes && (typeof changes[field] !== "number" || !Number.isFinite(changes[field]) || changes[field]! <= 0)) {
        throw new ReviewError("Cena un daudzums jānorāda kā pozitīvi skaitļi.");
      }
    }
    if ("vat_rate" in changes && ![0, 5, 12, 21].includes(changes.vat_rate!)) throw new ReviewError("Nederīga PVN likme.");
    for (const field of ["title", "unit"] as const) {
      if (field in changes && (typeof changes[field] !== "string" || changes[field]!.length > 500
        || (field === "title" && !changes[field]!.trim()))) throw new ReviewError("Nederīgs nosaukums vai mērvienība.");
    }
    const modified = { ...item, ...changes };
    if (moneyFields.every(field => item[field] != null)) {
      const gross = Math.round(Number(modified.price) * 100) * Number(modified.quantity);
      if (gross !== item.line_gross_cents) throw new ReviewError("Labojums nedrīkst mainīt fiksēto bruto summu.");
      if ("vat_rate" in changes && item.vat_rate != null && changes.vat_rate !== item.vat_rate) {
        throw new ReviewError("Fiksēto PVN momentuzņēmumu pārrakstīt nedrīkst.");
      }
    }
    return { key: raw.key, reason: reason(raw.reason), changes: { ...changes }, sourceItem: rawItem(order.items, Number(raw.key.split(":")[1])) };
  });
  if (snapshot.edits.some(edit => frozenOrders.has(source.get(edit.key)?.order.id ?? "") && !seen.has(edit.key))) {
    throw new ReviewError("Jau izmantotu labojumu dzēst nedrīkst.");
  }
  return validated;
}
export type ReviewLine = {
  key: string; orderId: string; orderNumber: string | null; original: unknown;
  item: HistoricalInvoiceItem; blocker: string | null; rejected: boolean; rejectionReason: string | null;
  frozen: boolean;
};
type PreparedLine = {
  source_key: string; order_id: string; order_number: string | null; order_date: string;
  product_title: string; quantity: number; unit: string | null; unit_price_cents: number;
  line_gross_cents: number; commission_rate: number; commission_cents: number; net_cents: number;
  vat_rate: number; vat_amount_cents: number; ex_vat_cents: number;
};
export type ReviewGroup = {
  sellerId: string; sellerName: string; keys: string[]; blockers: string[]; rejected: boolean;
  grossCents: number | null; commissionCents: number | null; netCents: number | null;
  invoice: { seller_id: string; total_gross_cents: number; total_commission_cents: number;
    total_product_vat_cents: number; total_ex_vat_cents: number; commission_vat_cents: number;
    courier_fee_cents: number; courier_order_count: number; total_net_cents: number };
  preparedLines: PreparedLine[];
};
export function prepareReview(snapshot: ReviewSnapshot) {
  const sellers = new Map(snapshot.source.sellers.map(seller => [seller.id, seller]));
  const invoiced = new Set(snapshot.source.invoices.map(invoice => invoice.seller_id));
  const frozenOrders = new Set(snapshot.source.invoices.flatMap(invoice => invoice.order_ids));
  const orphanInvoiceOrders = new Set(snapshot.source.invoices.filter(invoice => invoice.seller_id === null).flatMap(invoice => invoice.order_ids));
  const edits = new Map(snapshot.edits.map(edit => [edit.key, edit]));
  const holds = new Map(snapshot.holds.filter(hold => hold.rejected).map(hold => [hold.line_key, hold.reason]));
  const originals = new Map<string, unknown>(snapshot.source.orders.flatMap(order => {
    const items = Array.isArray(order.items) && order.items.length ? order.items : [null];
    return items.map((item, index) => [`${order.id}:${index}`, item] as const);
  }));
  const staleRejection = snapshot.holds.some(hold => hold.rejected
    && stable(hold.source_item) !== stable(originals.get(hold.line_key)));
  const vat = new Map(snapshot.source.listings.filter(row => [0, 5, 12, 21].includes(row.vat_rate)).map(row => [row.id, row.vat_rate]));
  const lines: ReviewLine[] = [];
  const groups = new Map<string, ReviewGroup>();
  for (const order of snapshot.source.orders) {
    const original = historicalItems(order.items);
    const stale = original.map((_, index) => {
      const edit = edits.get(`${order.id}:${index}`);
      return !!edit && stable(edit.sourceItem) !== stable(rawItem(order.items, index));
    });
    const items = original.map((item, index) => ({ ...item,
      ...(stale[index] ? {} : edits.get(`${order.id}:${index}`)?.changes) }));
    const allocation = orderAllocationBlocker(items);
    const numericChanges = original.some((_, index) => {
      const changes = edits.get(`${order.id}:${index}`)?.changes;
      return changes && ("price" in changes || "quantity" in changes);
    });
    let reconciliation: string | null = null;
    if (numericChanges) {
      const amounts = items.map(item => Math.round(Number(item.price) * 100) * Number(item.quantity));
      const paid = order.total_cents ?? (order.total_amount == null ? NaN : Math.round(Number(order.total_amount) * 100));
      const gross = amounts.reduce((sum, amount) => sum + amount, 0);
      if (!amounts.every(Number.isSafeInteger) || !Number.isSafeInteger(paid)
        || order.delivery_fee == null || !Number.isFinite(Number(order.delivery_fee)) || !Number.isSafeInteger(order.promo_discount_cents)
        || gross + Math.round(Number(order.delivery_fee) * 100) - (order.promo_discount_cents ?? 0) !== paid) {
        reconciliation = "Labotās pozīcijas nesakrīt ar apmaksāto pasūtījuma summu; jāveic manuāla saskaņošana.";
      }
    }
    items.forEach((item, index) => {
      const key = `${order.id}:${index}`, sellerId = historicalSellerKey(item);
      // An unknown/deleted seller's old invoice cannot be safely reallocated.
      const frozenAllocation = frozenOrders.has(order.id) && !uuidReference(original[index].seller_id);
      if (invoiced.has(sellerId) && snapshot.source.invoices.some(invoice =>
        invoice.seller_id === sellerId && invoice.order_ids.includes(order.id))) return;
      const assessment = assessHistoricalLine(item, vat);
      const unitMismatch = assessment.amounts && assessment.amounts.line_gross_cents !== Math.round(Number(item.price) * 100) * Number(item.quantity);
      const blocker = staleRejection ? "Noraidītas pozīcijas avots mainījies; vispirms pārskati noraidījumu."
        : stale[index] ? "Avota pozīcija mainījusies; labojumi jāpārskata un jāsaglabā no jauna."
        : allocation ?? reconciliation ?? (frozenAllocation || orphanInvoiceOrders.has(order.id)
          ? "Pasūtījumam jau ir vēsturisks rēķins; sadalījums jāsaskaņo atsevišķi."
          : invoiced.has(sellerId) ? "Periodam jau ir rēķins; jaunā pozīcija jāsaskaņo atsevišķi."
            : unitMismatch ? "Cena un daudzums nesakrīt ar fiksēto bruto summu." : assessment.blocker);
      const line: ReviewLine = { key, orderId: order.id, orderNumber: order.order_number,
        original: rawItem(order.items, index), item, blocker, rejected: holds.has(key),
        rejectionReason: holds.get(key) ?? null, frozen: frozenOrders.has(order.id) };
      lines.push(line);
      let group = groups.get(sellerId);
      if (!group) {
        group = { sellerId, sellerName: sellers.get(sellerId)?.legal_name || sellers.get(sellerId)?.name || sellerId,
          keys: [], blockers: [], rejected: false, grossCents: 0, commissionCents: 0, netCents: 0,
          invoice: { seller_id: sellerId, total_gross_cents: 0, total_commission_cents: 0,
            commission_vat_cents: 0, total_product_vat_cents: 0, total_ex_vat_cents: 0,
            courier_fee_cents: 0, courier_order_count: 0, total_net_cents: 0 }, preparedLines: [] };
        groups.set(sellerId, group);
      }
      group.keys.push(key);
      group.rejected ||= line.rejected;
      if (blocker) group.blockers.push(blocker);
      const snap = assessment.amounts;
      if (!snap || assessment.vatRate === null) {
        group.grossCents = group.commissionCents = group.netCents = null;
        return;
      }
      const productVat = Math.round(vatAmountFromInclusive(snap.line_gross_cents / 100, assessment.vatRate) * 100);
      group.preparedLines.push({
        source_key: key, order_id: order.id, order_number: order.order_number, order_date: order.paid_at.slice(0, 10),
        product_title: item.title!, quantity: Number(item.quantity), unit: item.unit ?? null,
        unit_price_cents: Math.round(Number(item.price) * 100), line_gross_cents: snap.line_gross_cents,
        commission_rate: snap.commission_rate, commission_cents: snap.commission_cents, net_cents: snap.net_cents,
        vat_rate: assessment.vatRate, vat_amount_cents: productVat, ex_vat_cents: snap.line_gross_cents - productVat,
      });
      group.invoice.total_gross_cents += snap.line_gross_cents;
      group.invoice.total_commission_cents += snap.commission_net_cents;
      group.invoice.commission_vat_cents += snap.commission_vat_cents;
      group.invoice.total_product_vat_cents += productVat;
      group.invoice.total_ex_vat_cents += snap.line_gross_cents - productVat;
    });
  }
  for (const group of groups.values()) {
    const seller = sellers.get(group.sellerId);
    if (!seller) group.blockers.push("Ražotājs nav atrasts; izvēlies un pamato pareizo saņēmēju.");
    else if (!seller.self_billing_agreed) group.blockers.push("Ražotājam jāapstiprina pašizrakstīšanas līgums.");
    else if (needsReconsent(seller.self_billing_agreement_version)) group.blockers.push("Ražotājam jāapstiprina aktuālā līguma versija.");
    else if (!seller.legal_name?.trim() || !seller.bank_iban?.trim()) group.blockers.push("Ražotāja profilā trūkst juridiskā nosaukuma vai IBAN.");
    const orderCount = new Set(group.preparedLines.map(line => line.order_id)).size;
    group.invoice.courier_order_count = seller?.delivery_mode === "courier" ? orderCount : 0;
    group.invoice.courier_fee_cents = group.invoice.courier_order_count * Math.round(COURIER_FEE * 100);
    group.invoice.total_net_cents = group.invoice.total_gross_cents - group.invoice.total_commission_cents
      - group.invoice.commission_vat_cents - group.invoice.courier_fee_cents;
    if (group.invoice.total_net_cents < 0) group.blockers.push("Izmaksājamā summa ir negatīva; nepieciešama atsevišķa saskaņošana.");
    if (Object.values(group.invoice).some(value => typeof value === "number" && (!Number.isSafeInteger(value) || Math.abs(value) > 2147483647))) {
      group.blockers.push("Finanšu summas pārsniedz pieļaujamās robežas.");
    }
    group.blockers = [...new Set(group.blockers)];
    if (group.grossCents !== null) {
      group.grossCents = group.invoice.total_gross_cents;
      group.commissionCents = group.invoice.total_commission_cents + group.invoice.commission_vat_cents;
      group.netCents = group.invoice.total_net_cents;
    }
  }
  for (const hold of snapshot.holds.filter(hold => hold.rejected && !originals.has(hold.line_key))) {
    groups.set(`removed:${hold.line_key}`, {
      sellerId: `removed:${hold.line_key}`, sellerName: "Vairs nepieejama noraidītā pozīcija",
      keys: [hold.line_key], blockers: ["Avota pozīcija vairs nav pieejama. Pārskati noraidījuma vēsturi."],
      rejected: true, grossCents: null, commissionCents: null, netCents: null, preparedLines: [],
      invoice: { seller_id: "", total_gross_cents: 0, total_commission_cents: 0, commission_vat_cents: 0,
        total_product_vat_cents: 0, total_ex_vat_cents: 0, courier_fee_cents: 0, courier_order_count: 0, total_net_cents: 0 },
    });
  }
  return { lines, groups: [...groups.values()] };
}
export function reviewView(snapshot: ReviewSnapshot, period: string) {
  const prepared = prepareReview(snapshot);
  return {
    period, sourceVersion: snapshot.sourceVersion, revision: snapshot.revision, edits: snapshot.edits,
    lines: prepared.lines, groups: prepared.groups.map(group => ({
      sellerId: group.sellerId, sellerName: group.sellerName, keys: group.keys, blockers: group.blockers,
      rejected: group.rejected, grossCents: group.grossCents, commissionCents: group.commissionCents, netCents: group.netCents,
    })),
    sellers: snapshot.source.sellers.map(seller => ({ id: seller.id, name: seller.legal_name || seller.name })),
    audit: snapshot.audit.map(({ id, action, reason, created_at, actor_id, before_value, after_value }) =>
      ({ id, action, reason, created_at, actor_id, before_value, after_value })),
  };
}
export type ReviewView = ReturnType<typeof reviewView>;
export async function mutateReview(db: SupabaseClient, actor: string, input: Record<string, unknown>) {
  if (Object.keys(input).some(key => !["period", "revision", "sourceVersion", "action", "reason", "edits", "sellerId"].includes(key))) {
    throw new ReviewError("Neatļauti pieprasījuma lauki.");
  }
  const period = reviewPeriod(input.period), snapshot = await reviewSnapshot(db, period);
  if (input.sourceVersion !== snapshot.sourceVersion || input.revision !== snapshot.revision) throw new ReviewError("Dati mainījušies. Atjauno priekšskatījumu.", 409);
  const action = input.action;
  if (!["save", "approve", "reject", "reopen"].includes(String(action))) throw new ReviewError("Nederīga darbība.");
  const why = reason(input.reason);
  const edits = action === "save" ? validateReviewEdits(input.edits, snapshot) : snapshot.edits;
  const group = prepareReview(snapshot).groups.find(group => group.sellerId === input.sellerId);
  if (action !== "save" && !group) throw new ReviewError("Grupa vairs nav pieejama.", 409);
  if (action === "approve" && (group!.blockers.length || group!.rejected || group!.preparedLines.length !== group!.keys.length)) {
    throw new ReviewError("Vispirms novērs visus grupas bloķēšanas iemeslus.");
  }
  const { data, error } = await db.rpc("invoice_review_mutate", {
    p_period: period, p_revision: snapshot.revision, p_source_version: snapshot.sourceVersion,
    p_action: action, p_actor: actor, p_reason: why, p_edits: edits,
    p_keys: group?.keys ?? [], p_invoice: action === "approve" ? group!.invoice : null,
    p_lines: action === "approve" ? group!.preparedLines : [],
  });
  if (error) throw new ReviewError("Izmaiņas nav saglabātas. Atjauno datus un pārbaudi, vai grupa jau nav apstrādāta.", 409);
  if (action === "approve") await notifyDraft(db, snapshot, group!.sellerId, data);
  return data;
}
export async function generateReviewedPeriod(db: SupabaseClient, period: Period) {
  const date = reviewPeriod(period.start.toISOString().slice(0, 10));
  const initial = await reviewSnapshot(db, date);
  const groups = prepareReview(initial).groups;
  const generated: { invoiceNumber: string; sellerId: string; netCents: number }[] = [];
  const skipped: { sellerId: string; reason: string }[] = [];
  for (const initialGroup of groups) {
    const snapshot = await reviewSnapshot(db, date);
    const group = prepareReview(snapshot).groups.find(group => group.sellerId === initialGroup.sellerId);
    if (!group) continue;
    const blocker = snapshot.revision > 0 ? "Periods nodots manuālai pārskatīšanai." : group.blockers[0];
    if (blocker || group.rejected) {
      skipped.push({ sellerId: group.sellerId, reason: blocker || "Grupa noraidīta." });
      continue;
    }
    const { data, error } = await db.rpc("invoice_review_mutate", {
      p_period: date, p_revision: 0, p_source_version: snapshot.sourceVersion, p_action: "automatic",
      p_reason: "Automātiska pilnas grupas sagatave", p_keys: group.keys, p_invoice: group.invoice, p_lines: group.preparedLines,
    });
    if (error) throw new ReviewError("Automātiskā ģenerēšana apturēta; dati mainījušies vai transakcija neizdevās.", 409);
    await notifyDraft(db, snapshot, group.sellerId, data);
    generated.push({ invoiceNumber: data.invoiceNumber, sellerId: group.sellerId, netCents: group.invoice.total_net_cents });
  }
  return { generated, skipped, totalSellers: groups.length };
}
async function notifyDraft(db: SupabaseClient, snapshot: ReviewSnapshot, sellerId: string,
  draft: { invoiceId: string; invoiceNumber: string }) {
  // This is deliberately outside the financial transaction. A provider failure
  // must never roll back a committed document or cause another invoice attempt.
  const userId = snapshot.source.sellers.find(seller => seller.id === sellerId)?.user_id;
  if (!userId) return;
  try {
    const { data, error } = await db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId);
    if (!error && data?.length) await sendPushToSubscriptions(data, {
      title: "Jauna rēķina sagatave", body: draft.invoiceNumber, url: `/dashboard/rekini/${draft.invoiceId}`,
    });
  } catch { /* Financial commit remains successful; do not retry issuance. */ }
}
