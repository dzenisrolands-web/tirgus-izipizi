import { attachTrackingCookie, sameTrackingOrigin, trackingSchemaReady, verifyTrackingToken } from "@/lib/order-tracking-access";
import { trackingBody, trackingDb, trackingJson, trackingMeta } from "@/lib/order-tracking-server";
export async function POST(req: Request) {
  if (!trackingSchemaReady()) return trackingJson({ error: "Izsekošana nav ieslēgta." }, 404);
  if (!sameTrackingOrigin(req)) return trackingJson({ error: "Forbidden" }, 403);
  let token: unknown;
  try { token = (await trackingBody(req)).token; } catch { return trackingJson({ error: "Nederīgs pieprasījums." }, 400); }
  const claim = typeof token === "string" ? verifyTrackingToken(token) : null;
  if (!claim) return trackingJson({ error: "Saite ir nederīga vai beigusies." }, 403);
  try {
    const db = trackingDb();
    const { data, error } = await db.from("orders").select("id").eq("order_number", claim.orderNumber).maybeSingle();
    if (error) throw error;
    const meta = data ? await trackingMeta(db, data.id) : null;
    if (!meta || meta.access_nonce !== claim.nonce || claim.expiresAt !== Math.floor(Date.parse(meta.link_expires_at) / 1000)) {
      return trackingJson({ error: "Saite ir atsaukta vai beigusies." }, 403);
    }
    return attachTrackingCookie(trackingJson({ ok: true, orderNumber: claim.orderNumber }), token as string, claim);
  } catch { return trackingJson({ error: "Piekļuvi neizdevās pārbaudīt." }, 503); }
}
