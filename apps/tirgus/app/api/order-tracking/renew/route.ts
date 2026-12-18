import { sameTrackingOrigin, trackingSchemaReady } from "@/lib/order-tracking-access";
import { trackingBody, trackingDb, trackingJson } from "@/lib/order-tracking-server";
export async function POST(req: Request) {
  if (!trackingSchemaReady()) return trackingJson({ error: "Izsekošana nav ieslēgta." }, 404);
  if (!sameTrackingOrigin(req)) return trackingJson({ error: "Forbidden" }, 403);
  try {
    const body = await trackingBody(req);
    if (typeof body.orderNumber !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(body.orderNumber)) {
      return trackingJson({ error: "Nederīgs pasūtījuma numurs." }, 400);
    }
    // DB throttles to once per 15 minutes and sends only to the saved checkout email.
    // The response never confirms the existence of an order or reveals its email.
    await trackingDb().rpc("order_tracking_renew", { p_order_number: body.orderNumber });
    return trackingJson({ ok: true, message: "Ja pasūtījums ir pieejams, saite tiks nosūtīta uz pirkuma e-pastu." }, 202);
  } catch { return trackingJson({ error: "Neizdevās pieņemt pieprasījumu." }, 503); }
}
