import { supabase } from "./supabase";

/** Only recorded durations may cross into public listing props. */
export type PublicDeliveryAverage = {
  averageConfirmationHours: number;
  averageReadyHours: number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One aggregate read per seller list; never read anonymous order records. */
export async function fetchPublicDeliveryAverages(ids: string[]): Promise<Map<string, PublicDeliveryAverage>> {
  const averages = new Map<string, PublicDeliveryAverage>();
  if (typeof window !== "undefined" || process.env.ORDER_TRACKING_ENABLED !== "true") return averages;
  const sellerIds = [...new Set(ids.filter(id => UUID_RE.test(id)).map(id => id.toLowerCase()))];
  if (!sellerIds.length) return averages;

  try {
    const { data, error } = await supabase.rpc("order_tracking_public_averages", { p_seller_ids: sellerIds });
    if (error || !Array.isArray(data)) return averages;
    for (const row of data) {
      if (!row || typeof row !== "object") return new Map();
      const { seller_id, average_confirmation_hours, average_ready_hours } = row;
      if (typeof seller_id !== "string" || !sellerIds.includes(seller_id) || averages.has(seller_id)
        || typeof average_confirmation_hours !== "number" || !Number.isFinite(average_confirmation_hours)
        || typeof average_ready_hours !== "number" || !Number.isFinite(average_ready_hours)
        || average_confirmation_hours < 0 || average_ready_hours < average_confirmation_hours) return new Map();
      // Explicit allowlist: never forward other RPC fields into serialized props.
      averages.set(seller_id, {
        averageConfirmationHours: average_confirmation_hours,
        averageReadyHours: average_ready_hours,
      });
    }
  } catch {
    return new Map();
  }
  return averages;
}
