import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMISSION_RATE, commissionSnapshot, type CommissionSnapshot } from "@/lib/commission";
import { listingReference, uuidReference } from "./references";

export type HistoricalInvoiceItem = {
  id?: string | null; listing_id?: string | null; seller_id?: string | null;
  title?: string; unit?: string | null;
  price: number; quantity: number; vat_rate?: number | null; commission_rate?: number | null;
  line_gross_cents?: number | null; commission_net_cents?: number | null;
  commission_vat_cents?: number | null; commission_cents?: number | null; net_cents?: number | null;
};
type Amounts = Omit<CommissionSnapshot, "vat_rate">;
const fields = ["line_gross_cents", "commission_net_cents", "commission_vat_cents", "commission_cents", "net_cents"] as const;
const validVat = (value: unknown): value is number => typeof value === "number" && [0, 5, 12, 21].includes(value);
const numeric = (value: unknown): number => typeof value === "number" ? value
  : typeof value === "string" && /^[0-9]+(?:[.][0-9]+)?$/.test(value) ? Number(value) : NaN;

export function historicalItems(value: unknown): HistoricalInvoiceItem[] {
  const invalid = (): HistoricalInvoiceItem => ({ price: NaN, quantity: NaN });
  if (!Array.isArray(value) || value.length === 0) return [invalid()];
  return value.map(item => item && typeof item === "object" && !Array.isArray(item)
    ? item as HistoricalInvoiceItem : invalid());
}

export function historicalSellerKey(item: HistoricalInvoiceItem): string {
  return uuidReference(item.seller_id) ?? (typeof item.seller_id === "string" && item.seller_id.trim()
    ? item.seller_id.trim() : "[unassigned]");
}

export function orderAllocationBlocker(items: HistoricalInvoiceItem[]): string | null {
  return items.some(item => !uuidReference(item.seller_id))
    ? "Pasūtījumā ir nenosakāma ražotāja pozīcija; nepieciešama manuāla pārbaude" : null;
}

export async function historicalListingVat(
  db: SupabaseClient, orders: { items: HistoricalInvoiceItem[] | null }[],
): Promise<Map<string, number>> {
  const ids = [...new Set(orders.flatMap(order => historicalItems(order.items)
    .filter(item => item.vat_rate == null).map(listingReference).filter((id): id is string => id !== null)))];
  const vat = new Map<string, number>();
  for (let from = 0; from < ids.length; from += 200) {
    const result = await db.from("listings").select("id,vat_rate").in("id", ids.slice(from, from + 200));
    if (result.error) throw result.error;
    if (!Array.isArray(result.data)) throw new Error("Historical VAT lookup unavailable");
    for (const row of result.data) {
      const id = uuidReference(row.id);
      if (id && validVat(row.vat_rate)) vat.set(id, row.vat_rate);
    }
  }
  return vat;
}

/** Block the entire seller/period if any line cannot be billed safely. */
export function assessHistoricalLine(item: HistoricalInvoiceItem, vat: Map<string, number>): {
  amounts: Amounts | null; vatRate: number | null; blocker: string | null;
} {
  const price = numeric(item.price), quantity = numeric(item.quantity);
  if (!Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0
    || Math.abs(price * 100 - Math.round(price * 100)) > 0.000001
    || !Number.isSafeInteger(Math.round(price * 100) * quantity)) {
    return { amounts: null, vatRate: null, blocker: "Jāpārbauda vēsturiskās preces cena vai daudzums" };
  }
  if (typeof item.title !== "string" || !item.title.trim()) {
    return { amounts: null, vatRate: null, blocker: "Jāpārbauda vēsturiskās preces nosaukums" };
  }
  const reference = listingReference(item);
  const vatRate = item.vat_rate != null ? (validVat(item.vat_rate) ? item.vat_rate : null)
    : reference ? vat.get(reference) ?? null : null;
  const complete = fields.every(field => item[field] != null);
  if (fields.some(field => item[field] != null && (!Number.isSafeInteger(item[field]) || item[field]! < 0))) {
    return { amounts: null, vatRate, blocker: "Jāpārbauda saglabātās finanšu summas" };
  }
  let amounts: Amounts | null = null;
  if (complete) {
    const gross = item.line_gross_cents!, commission = item.commission_cents!;
    if (item.net_cents! + commission !== gross || item.commission_net_cents! + item.commission_vat_cents! !== commission) {
      return { amounts: null, vatRate, blocker: "Nesakrīt saglabāto finanšu summu bilance" };
    }
    amounts = {
      commission_rate: item.commission_rate ?? COMMISSION_RATE, line_gross_cents: gross,
      commission_net_cents: item.commission_net_cents!, commission_vat_cents: item.commission_vat_cents!,
      commission_cents: commission, net_cents: item.net_cents!,
    };
  } else if (vatRate !== null) {
    amounts = commissionSnapshot(price, quantity, vatRate);
  }
  let blocker: string | null = null;
  if (!uuidReference(item.seller_id)) blocker = "Jāpārbauda vēsturiskā ražotāja atsauce";
  else if (vatRate === null) blocker = "Nav droši nosakāma vēsturiskās preces PVN likme";
  else if (item.commission_rate != null && (!Number.isFinite(item.commission_rate)
    || item.commission_rate < 0 || item.commission_rate > 100)) blocker = "Jāpārbauda saglabātā komisijas likme";
  return { amounts, vatRate, blocker };
}
