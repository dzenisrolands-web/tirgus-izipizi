export const STATISTICS_DATASETS = [
  "paidOrdersRes", "allOrdersRes", "listingsRes", "sellersRes", "expiringRes",
  "pwaShownRes", "pwaAcceptedRes", "pwaStandaloneRes", "lookupsRes", "pageViewsRes",
  "promoCodesRes", "promoRedemptionsRes", "emailSubsRes", "invoicesRes",
] as const;

export type StatisticsDataset = { data: unknown[]; count: number | null };
export type AdminStatisticsSnapshot = {
  asOf: string;
  todayStart: string;
  weekStart: string;
  monthStart: string;
  datasets: Record<typeof STATISTICS_DATASETS[number], StatisticsDataset>;
};

export function isStatisticsSnapshot(value: unknown): value is AdminStatisticsSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Record<string, unknown>;
  for (const key of ["asOf", "todayStart", "weekStart", "monthStart"]) {
    if (typeof snapshot[key] !== "string" || !Number.isFinite(Date.parse(snapshot[key]))) return false;
  }
  if (!snapshot.datasets || typeof snapshot.datasets !== "object") return false;
  const datasets = snapshot.datasets as Record<string, unknown>;
  return STATISTICS_DATASETS.every(key => {
    const dataset = datasets[key];
    if (!dataset || typeof dataset !== "object") return false;
    const row = dataset as Record<string, unknown>;
    return Array.isArray(row.data)
      && (row.count === null || (Number.isSafeInteger(row.count) && Number(row.count) >= 0));
  });
}
