import type { SupabaseClient } from "@supabase/supabase-js";
import { periodForDate } from "./period";
import { prepareReview, reviewSnapshot } from "./review";

export type MissingInvoice = {
  sellerId: string; sellerName: string; periodStart: string; periodEnd: string; periodLabel: string;
  orderCount: number; grossCents: number | null; commissionCents: number | null; netCents: number | null;
  blocker: string | null; rejected: boolean;
};

/** Read-only; use the same saved corrections and assessments as every writer. */
export async function findMissingInvoices(db: SupabaseClient, now = new Date()): Promise<MissingInvoice[]> {
  const current = periodForDate(now).start;
  const dates = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("orders").select("id,paid_at")
      .eq("payment_status", "paid").not("paid_at", "is", null).lt("paid_at", current.toISOString())
      .order("id").range(from, from + 999);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Invoice readiness orders unavailable");
    for (const order of data) {
      const period = periodForDate(new Date(order.paid_at));
      if (period.start < current) dates.add(period.start.toISOString().slice(0, 10));
    }
    if (data.length < 1000) break;
  }
  // Keep rejected/orphaned workspaces discoverable even after source sales change.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("invoice_review_periods").select("period_start")
      .lt("period_start", current.toISOString().slice(0, 10)).order("period_start").range(from, from + 999);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Invoice review workspaces unavailable");
    for (const row of data) dates.add(row.period_start);
    if (data.length < 1000) break;
  }
  const missing: MissingInvoice[] = [];
  for (const date of [...dates].sort()) {
    const period = periodForDate(new Date(`${date}T00:00:00Z`));
    const prepared = prepareReview(await reviewSnapshot(db, date));
    for (const group of prepared.groups) missing.push({
      sellerId: group.sellerId, sellerName: group.sellerName, periodStart: date,
      periodEnd: period.end.toISOString().slice(0, 10), periodLabel: period.label,
      orderCount: new Set(prepared.lines.filter(line => group.keys.includes(line.key)).map(line => line.orderId)).size,
      grossCents: group.grossCents, commissionCents: group.commissionCents, netCents: group.netCents,
      blocker: group.rejected ? "Grupa noraidīta; norēķinu saistības nav norakstītas." : group.blockers[0] ?? null,
      rejected: group.rejected,
    });
  }
  return missing;
}
