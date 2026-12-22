import {
  franchiseIdentity, assertFranchiseReady, franchiseBody, franchiseDecision,
  franchiseRpc, franchiseState, franchiseAdminApplication, franchiseCursor, franchiseJson, franchiseFailure,
} from "@/lib/franchise-server";

export async function GET(req: Request) {
  try {
    const { client } = await franchiseIdentity(req, true);
    const cursor = franchiseCursor(req);
    await assertFranchiseReady(client);
    const rows = await franchiseRpc(client, "marketplace_partner_list", cursor);
    if (!Array.isArray(rows) || rows.length > 51) throw new Error("Invalid queue");
    const projected = rows.map(franchiseAdminApplication);
    const items = projected.slice(0, 50);
    const last = items.at(-1);
    const nextCursor = projected.length > 50 && last
      ? Buffer.from(JSON.stringify({ at: last.submittedAt, id: last.id })).toString("base64url") : null;
    return franchiseJson({ ok: true, items, nextCursor });
  } catch (error) { return franchiseFailure(error); }
}
export async function POST(req: Request) {
  try {
    const { client, user } = await franchiseIdentity(req, true);
    const input = franchiseDecision(await franchiseBody(req));
    await assertFranchiseReady(client);
    const state = franchiseState(await franchiseRpc(client, "marketplace_partner_review", {
      p_actor_id: user.id, p_application_id: input.applicationId, p_action: input.action,
      p_expected_revision: input.revision, p_reason: input.reason, p_request_id: input.requestId,
    }));
    return franchiseJson({ ok: true, state });
  } catch (error) { return franchiseFailure(error); }
}
