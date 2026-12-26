import {
  franchiseIdentity, assertFranchiseReady, franchiseBody, franchiseSubmission,
  franchiseRpc, franchiseState, franchiseJson, franchiseFailure,
} from "@/lib/franchise-server";

export async function GET(req: Request) {
  try {
    const { client, user } = await franchiseIdentity(req);
    await assertFranchiseReady(client);
    const state = franchiseState(await franchiseRpc(client, "marketplace_partner_state", { p_user_id: user.id }));
    return franchiseJson({ ok: true, state });
  } catch (error) { return franchiseFailure(error); }
}
export async function POST(req: Request) {
  try {
    const { client, user } = await franchiseIdentity(req);
    const input = franchiseSubmission(await franchiseBody(req));
    await assertFranchiseReady(client);
    const value = await franchiseRpc(client, "marketplace_partner_submit", {
      p_user_id: user.id, p_email: user.email!.toLowerCase(), p_payload: input.payload,
      p_request_id: input.requestId, p_expected_revision: input.revision,
    });
    if (!value || typeof value !== "object" || !("submissionCreated" in value) || typeof value.submissionCreated !== "boolean") throw new Error("Invalid submission receipt");
    const state = franchiseState(value);
    return franchiseJson({ ok: true, state, submissionCreated: value.submissionCreated });
  } catch (error) { return franchiseFailure(error); }
}
