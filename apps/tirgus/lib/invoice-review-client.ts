import { supabase } from "./supabase";
import type { ReviewView } from "./invoice/review";

export async function invoiceReviewRequest(period: string, body?: Record<string, unknown>, signal?: AbortSignal) {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error("Piesakies ar superadmina kontu.");
  const response = await fetch(`/api/admin/invoice-reviews?period=${encodeURIComponent(period)}`, {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify({ ...body, period }) } : {}),
  });
  const payload = await response.json();
  if (!response.ok || payload.ok !== true) throw new Error(payload.error || "Pārskatīšana nav pieejama.");
  return payload as { ok: true; review: ReviewView; result?: { invoiceId?: string } };
}
