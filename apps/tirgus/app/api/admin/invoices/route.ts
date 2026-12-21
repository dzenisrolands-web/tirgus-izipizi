import { assertSuperAdmin } from "@/lib/admin-auth";
import { invoiceReadHeaders, readInvoiceHistory } from "@/lib/invoice/history";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const auth = await assertSuperAdmin(req);
    if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status, headers: invoiceReadHeaders });
    const invoices = await readInvoiceHistory(auth.supabase);
    return Response.json({ ok: true, invoices, totalCount: invoices.length }, { headers: invoiceReadHeaders });
  } catch {
    return Response.json({ error: "Neizdevās ielādēt rēķinu vēsturi." }, { status: 503, headers: invoiceReadHeaders });
  }
}
