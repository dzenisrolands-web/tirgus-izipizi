import { assertSuperAdmin } from "@/lib/admin-auth";
import { invoiceReadHeaders, readInvoiceDetail } from "@/lib/invoice/history";
import { uuidReference } from "@/lib/invoice/references";

export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await assertSuperAdmin(req);
    if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status, headers: invoiceReadHeaders });
    const id = uuidReference((await ctx.params).id);
    if (!id) return Response.json({ error: "Nederīgs rēķins." }, { status: 400, headers: invoiceReadHeaders });
    const detail = await readInvoiceDetail(auth.supabase, id);
    if (!detail) return Response.json({ error: "Rēķins nav atrasts." }, { status: 404, headers: invoiceReadHeaders });
    return Response.json({ ok: true, ...detail }, { headers: invoiceReadHeaders });
  } catch {
    return Response.json({ error: "Neizdevās ielādēt rēķinu." }, { status: 503, headers: invoiceReadHeaders });
  }
}
