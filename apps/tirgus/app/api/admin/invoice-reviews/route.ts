import { assertSuperAdmin } from "@/lib/admin-auth";
import { invoiceReadHeaders } from "@/lib/invoice/history";
import { mutateReview, reviewPeriod, reviewSnapshot, reviewView, ReviewError } from "@/lib/invoice/review";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const auth = await assertSuperAdmin(req);
    if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status, headers: invoiceReadHeaders });
    const period = reviewPeriod(new URL(req.url).searchParams.get("period"));
    return Response.json({ ok: true, review: reviewView(await reviewSnapshot(auth.supabase, period), period) }, { headers: invoiceReadHeaders });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: Request) {
  try {
    const auth = await assertSuperAdmin(req);
    if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status, headers: invoiceReadHeaders });
    const length = Number(req.headers.get("content-length"));
    if (length > 1_000_000) throw new ReviewError("Pieprasījums ir pārāk liels.", 413);
    const text = await req.text();
    if (text.length > 1_000_000) throw new ReviewError("Pieprasījums ir pārāk liels.", 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { throw new ReviewError("Nederīgs JSON."); }
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ReviewError("Nederīgs pieprasījums.");
    const result = await mutateReview(auth.supabase, auth.user.id, input as Record<string, unknown>);
    return Response.json({ ok: true, result }, { headers: invoiceReadHeaders });
  } catch (error) {
    return failure(error);
  }
}
function failure(error: unknown) {
  return Response.json({ error: error instanceof ReviewError ? error.message : "Pārskatīšana nav pieejama." },
    { status: error instanceof ReviewError ? error.status : 503, headers: invoiceReadHeaders });
}
