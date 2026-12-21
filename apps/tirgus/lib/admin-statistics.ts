import type { SupabaseClient } from "@supabase/supabase-js";
import { STATISTICS_DATASETS, type AdminStatisticsSnapshot, type StatisticsDataset } from "./admin-statistics-contract";

function dayStart(now: Date, daysAgo: number) {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - daysAgo);
  return day.toISOString();
}

/** Server-used loader. Call only after assertSuperAdmin has verified the request. */
export async function loadAdminStatistics(
  supabase: SupabaseClient, now = new Date(),
): Promise<AdminStatisticsSnapshot> {
  const todayStart = dayStart(now, 0);
  const weekStart = dayStart(now, 6);
  const monthStart = dayStart(now, 29);
  const fortyNineDaysAgo = dayStart(now, 48);
  const threeDaysAhead = new Date(now.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
  const results = await Promise.all([
    supabase.from("orders")
      .select("id, status, payment_status, total_cents, items, delivery_type, delivery_info, paid_at, created_at")
      .or(`paid_at.gte.${fortyNineDaysAgo},and(payment_status.eq.paid,created_at.gte.${fortyNineDaysAgo}),and(status.in.(paid,processing,shipped,delivered),created_at.gte.${fortyNineDaysAgo})`)
      .order("paid_at", { ascending: false }),
    supabase.from("orders").select("status", { count: "exact", head: false }),
    supabase.from("listings").select("id, title, status, seller_id, freshness_date"),
    supabase.from("sellers").select("id, name, farm_name, delivery_mode"),
    supabase.from("listings").select("id, title, status, seller_id, freshness_date")
      .eq("status", "active").not("freshness_date", "is", null)
      .lte("freshness_date", threeDaysAhead).order("freshness_date", { ascending: true }).limit(20),
    supabase.from("pwa_events").select("*", { count: "exact", head: true }).eq("event_type", "prompt_shown"),
    supabase.from("pwa_events").select("*", { count: "exact", head: true }).eq("event_type", "prompt_accepted"),
    supabase.from("pwa_events").select("*", { count: "exact", head: true }).eq("event_type", "standalone_visit"),
    supabase.from("delivery_lookups").select("postal_code, city, address, zone, outside_zones, created_at")
      .gte("created_at", monthStart).order("created_at", { ascending: false }),
    supabase.from("page_views").select("path, created_at").gte("created_at", monthStart),
    supabase.from("promo_codes").select("id, code, type, max_uses, used_count, active, created_at"),
    supabase.from("promo_redemptions").select("id, code, discount_cents, created_at").order("created_at", { ascending: false }),
    supabase.from("email_subscribers").select("id, email, source, mailerlite_synced, subscribed_at").order("subscribed_at", { ascending: false }),
    supabase.from("invoices").select("seller_id, seller_legal_name, period_start, total_gross_cents, total_commission_cents, commission_vat_cents, total_net_cents, status"),
  ]);
  const heads = new Set(["pwaShownRes", "pwaAcceptedRes", "pwaStandaloneRes"]);
  const datasets = {} as AdminStatisticsSnapshot["datasets"];
  for (let index = 0; index < STATISTICS_DATASETS.length; index++) {
    const name = STATISTICS_DATASETS[index];
    const result = results[index];
    if (result.error || (!heads.has(name) && !Array.isArray(result.data))
      || (heads.has(name) && (!Number.isSafeInteger(result.count) || result.count! < 0))) {
      throw new Error("Statistics dataset unavailable");
    }
    const dataset: StatisticsDataset = { data: result.data ?? [], count: result.count ?? null };
    datasets[name] = dataset;
  }
  return { asOf: now.toISOString(), todayStart, weekStart, monthStart, datasets };
}
