export async function GET() {
  return Response.json({
    ready: false, stage: "prelaunch",
    authenticationEnabled: false, partnerDataConnected: false,
  }, { status: 503, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}
