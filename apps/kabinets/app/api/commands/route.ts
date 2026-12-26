/** Intentionally disconnected during foundation work; never parse or persist a submitted body. */
export async function POST() {
  return Response.json({
    ok: false, code: "CABINET_NOT_ACTIVATED",
    error: "Kabineta darbības vēl nav aktivizētas. Dati nav saglabāti.",
  }, { status: 503, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}
