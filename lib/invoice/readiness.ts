/**
 * Finds paid sales that should already have a self-billing invoice but don't
 * (e.g. seller is missing legal data / IBAN / self-billing consent, or the
 * cron didn't run). Server-side only — pass a service-role client.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { lineCommission } from "@/lib/commission";
import { SELF_BILLING_VERSION, needsReconsent } from "@/lib/legal/self-billing";
import { periodForDate } from "./period";

export type MissingInvoice = {
  sellerId: string;
  sellerName: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string;
  periodLabel: string;
  orderCount: number;
  grossCents: number;
  commissionCents: number;
  netCents: number;
  /** Why the generator would skip it right now; null = ready, just not generated yet. */
  blocker: string | null;
};

type Item = {
  price: number;
  quantity: number;
  seller_id?: string | null;
  vat_rate?: number | null;
  commission_cents?: number | null;
  commission_net_cents?: number | null;
  commission_vat_cents?: number | null;
  net_cents?: number | null;
  line_gross_cents?: number | null;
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
      .range(from, from + 999);
    if (error) throw error;
    orders.push(...((data ?? []) as typeof orders));
    if (!data || data.length < 1000) break;
  }

  const { data: invoices, error: invErr } = await supabase
    .from("invoices")
    .select("seller_id, period_start, status")
    .neq("status", "cancelled");
  if (invErr) throw invErr;
  const invoiced = new Set((invoices ?? []).map((i) => `${i.seller_id}|${i.period_start}`));

  const groups = new Map<string, MissingInvoice & { orderIds: Set<string> }>();
  for (const o of orders) {
    const period = periodForDate(new Date(o.paid_at));
    if (period.start.getTime() >= currentPeriodStart) continue; // period still open
    const ps = period.start.toISOString().split("T")[0];
    for (const it of o.items ?? []) {
      if (!it.seller_id) continue;
      const key = `${it.seller_id}|${ps}`;
      if (invoiced.has(key)) continue;
      let g = groups.get(key);
      if (!g) {
        g = {
          sellerId: it.seller_id,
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
      const snap = lineCommission(it);
      g.orderIds.add(o.id);
      g.grossCents += snap.line_gross_cents;
      g.commissionCents += snap.commission_cents;
      g.netCents += snap.net_cents;
    }
  }
  if (groups.size === 0) return [];

  const sellerIds = Array.from(new Set(Array.from(groups.values()).map((g) => g.sellerId)));
  const { data: sellers } = await supabase
    .from("sellers")
    .select("id, name, legal_name, bank_iban, self_billing_agreed, self_billing_agreement_version")
    .in("id", sellerIds);
  const sellerMap = new Map((sellers ?? []).map((s) => [s.id as string, s]));

  return Array.from(groups.values())
    .map(({ orderIds, ...g }) => {
      const s = sellerMap.get(g.sellerId);
      let blocker: string | null = null;
      if (!s) blocker = "Ražotājs nav atrasts (dzēsts?)";
      else if (!s.self_billing_agreed) blocker = "Nav piekritis pašizrakstīšanas līgumam";
      else if (needsReconsent(s.self_billing_agreement_version))
        blocker = `Jāapstiprina līguma versija ${SELF_BILLING_VERSION}`;
      else if (!s.legal_name || !s.bank_iban) blocker = "Trūkst juridiskā nosaukuma vai IBAN";
      return {
        ...g,
        sellerName: (s?.legal_name || s?.name || "—") as string,
        orderCount: orderIds.size,
        blocker,
      };
    })
    .sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.sellerName.localeCompare(b.sellerName));
}
