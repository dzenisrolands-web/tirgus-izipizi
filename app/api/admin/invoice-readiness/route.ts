import { NextResponse } from "next/server";
import { assertSuperAdmin } from "@/lib/admin-auth";
import { findMissingInvoices } from "@/lib/invoice/readiness";

/**
 * GET /api/admin/invoice-readiness
 * Paid sales in already-closed periods that have no invoice yet, with the
 * reason the generator would skip them. Super-admin only.
 */
export async function GET(req: Request) {
  const auth = await assertSuperAdmin(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const missing = await findMissingInvoices(auth.supabase);
    return NextResponse.json({ ok: true, missing });
  } catch (err) {
    console.error("[admin/invoice-readiness] failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "unknown" }, { status: 500 });
  }
}
