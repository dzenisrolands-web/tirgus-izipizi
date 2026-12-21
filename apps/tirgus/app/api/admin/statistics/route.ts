import { assertSuperAdmin } from "@/lib/admin-auth";
import { loadAdminStatistics } from "@/lib/admin-statistics";

export const dynamic = "force-dynamic";
const privateHeaders = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export async function GET(req: Request) {
  try {
    const auth = await assertSuperAdmin(req);
    if ("error" in auth) {
      return Response.json({ error: auth.error }, { status: auth.status, headers: privateHeaders });
    }
    // No statistics queries, including subscriber reads, run before this guard.
    const snapshot = await loadAdminStatistics(auth.supabase);
    return Response.json({ ok: true, snapshot }, { headers: privateHeaders });
  } catch {
    return Response.json({ error: "Neizdevās ielādēt statistiku." }, { status: 503, headers: privateHeaders });
  }
}
