import { cabinetFoundationPreviewEnabled } from "../../../lib/cabinet-preview";

export async function GET() {
  return Response.json({
    ready: false, stage: cabinetFoundationPreviewEnabled() ? "foundation-preview" : "prelaunch",
    authenticationEnabled: false, partnerDataConnected: false,
  }, { status: 503, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}
