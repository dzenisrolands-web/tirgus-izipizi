/**
 * Finds paid sales that should already have a self-billing invoice but don't
 * (e.g. seller is missing legal data / IBAN / self-billing consent, or the
 * cron didn't run). Server-side only — pass a service-role client.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { COURIER_FEE } from "@/lib/commission";
import { SELF_BILLING_VERSION, needsReconsent } from "@/lib/legal/self-billing";
import { periodForDate } from "./period";
import { assessHistoricalLine, historicalItems, historicalListingVat, historicalSellerKey, orderAllocationBlocker } from "./historical-lines";
import { uuidReference } from "./references";

export type MissingInvoice = {
  sellerId: string;
  sellerName: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string;
  periodLabel: string;
  orderCount: number;
  grossCents: number | null;
  commissionCents: number | null;
  netCents: number | null;
  /** Why the generator would skip it right now; null = ready, just not generated yet. */
  blocker: string | null;
};

type Item = {
  id?: string;
  listing_id?: string | null;
  price: number;
  quantity: number;
  seller_id?: string | null;
  vat_rate?: number | null;
  commission_cents?: number | null;
  commission_net_cents?: number | null;
  commission_vat_cents?: number | null;
  net_cents?: number | null;
  line_gross_cents?: number | null;
  commission_rate?: number | null;
};

export async function findMissingInvoices(supabase: SupabaseClient, now = new Date()): Promise<MissingInvoice[]> {
  const currentPeriodStart = periodForDate(now).start.getTime();

  const orders: { id: string; paid_at: string; items: Item[] | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("orders")
      .select("id, paid_at, items")
      .eq("payment_status", "paid")
      .not("paid_at", "is", null)
      .lt("paid_at", new Date(currentPeriodStart).toISOString())
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    orders.push(...((data ?? []) as typeof orders));
    if (!data || data.length < 1000) break;
  }

  // Generation's unique seller/period constraint also includes cancelled
  // invoices. Never offer a second invoice for an already occupied period.
  const invoiced = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("invoices")
      .select("id, seller_id, period_start").order("id").range(from, from + 999);
    if (error) throw error;
    for (const invoice of data ?? []) invoiced.add(`${invoice.seller_id}|${invoice.period_start}`);
    if (!data || data.length < 1000) break;
  }
  const listingVat = await historicalListingVat(supabase, orders);

  const groups = new Map<string, MissingInvoice & { orderIds: Set<string> }>();
  for (const o of orders) {
    const period = periodForDate(new Date(o.paid_at));
    if (period.start.getTime() >= currentPeriodStart) continue; // period still open
    const ps = period.start.toISOString().split("T")[0];
    const items = historicalItems(o.items);
    const allocationBlocker = orderAllocationBlocker(items);
    for (const it of items) {
      const sellerId = historicalSellerKey(it);
      const key = `${sellerId}|${ps}`;
      if (invoiced.has(key)) continue;
      let g = groups.get(key);
      if (!g) {
        g = {
          sellerId,
          sellerName: "",
          periodStart: ps,
          periodEnd: period.end.toISOString().split("T")[0],
          periodLabel: period.label,
          orderCount: 0,
          grossCents: 0,
          commissionCents: 0,
          netCents: 0,
          blocker: null,
          orderIds: new Set(),
        };
        groups.set(key, g);
      }
      const assessment = assessHistoricalLine(it, listingVat);
      const snap = assessment.amounts;
      g.orderIds.add(o.id);
      g.blocker ??= allocationBlocker;
      g.blocker ??= assessment.blocker;
      if (!snap) {
        g.grossCents = g.commissionCents = g.netCents = null;
      } else if (g.grossCents !== null && g.commissionCents !== null && g.netCents !== null) {
        g.grossCents += snap.line_gross_cents;
        g.commissionCents += snap.commission_cents;
        g.netCents += snap.net_cents;
      }
    }
  }
  if (groups.size === 0) return [];

  const sellerIds = Array.from(new Set(Array.from(groups.values()).map((g) => uuidReference(g.sellerId))
    .filter((id): id is string => id !== null)));
  const sellers = [];
  for (let from = 0; from < sellerIds.length; from += 200) {
    const { data, error } = await supabase
      .from("sellers")
      .select("id, name, legal_name, bank_iban, self_billing_agreed, self_billing_agreement_version, delivery_mode")
      .in("id", sellerIds.slice(from, from + 200));
    if (error) throw error;
    sellers.push(...(data ?? []));
  }
  const sellerMap = new Map((sellers ?? []).map((s) => [s.id as string, s]));

  return Array.from(groups.values())
    .map(({ orderIds, ...g }) => {
      const s = sellerMap.get(g.sellerId);
      let blocker: string | null = g.blocker;
      if (!blocker) {
        if (!s) blocker = "Ražotājs nav atrasts (dzēsts?)";
        else if (!s.self_billing_agreed) blocker = "Nav piekritis pašizrakstīšanas līgumam";
        else if (needsReconsent(s.self_billing_agreement_version))
          blocker = `Jāapstiprina līguma versija ${SELF_BILLING_VERSION}`;
        else if (!s.legal_name || !s.bank_iban) blocker = "Trūkst juridiskā nosaukuma vai IBAN";
      }
      return {
        ...g,
        sellerName: (s?.legal_name || s?.name || "—") as string,
        orderCount: orderIds.size,
        netCents: g.netCents === null ? null
          : g.netCents - (s?.delivery_mode === "courier" ? Math.round(COURIER_FEE * 100) * orderIds.size : 0),
        blocker,
      };
    })
    .sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.sellerName.localeCompare(b.sellerName));
}
