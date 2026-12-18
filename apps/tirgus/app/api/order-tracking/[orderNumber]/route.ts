import { readTracking, trackingJson } from "@/lib/order-tracking-server";
import { trackingSchemaReady } from "@/lib/order-tracking-access";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ orderNumber: string }> }) {
  if (!trackingSchemaReady()) return trackingJson({ error: "Izsekošana pašlaik nav ieslēgta." }, 404);
  try { return await readTracking(req, (await ctx.params).orderNumber); }
  catch { return trackingJson({ error: "Statusu neizdevās atjaunot. Mēģini vēlreiz." }, 503); }
}
