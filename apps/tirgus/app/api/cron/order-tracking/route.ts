import { trackingDb, trackingJson } from "@/lib/order-tracking-server";
import { processTrackingNotifications } from "@/lib/order-tracking-notifications";
export const maxDuration = 60;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return trackingJson({ error: "Unauthorized" }, 401);
  }
  try { return trackingJson({ ok: true, ...await processTrackingNotifications(trackingDb()) }); }
  catch { return trackingJson({ error: "Paziņojumu apstrāde neizdevās." }, 503); }
}
