/**
 * Both cron and manual period generation use the review-aware, atomic writer.
 * Missing review migration is a hard stop, not a fallback to legacy inserts.
 */
import { createClient } from "@supabase/supabase-js";
import type { Period } from "./period";
import { generateReviewedPeriod } from "./review";

export async function generateInvoicesForPeriod(period: Period) {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!);
  return generateReviewedPeriod(db, period);
}
