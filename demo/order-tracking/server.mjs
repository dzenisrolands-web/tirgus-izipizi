import http from "node:http";
import { readFile } from "node:fs/promises";
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
]);
const server = http.createServer(async (req, res) => {
  const asset = assets.get(new URL(req.url, "http://127.0.0.1").pathname);
  if (!asset || !["GET", "HEAD"].includes(req.method)) { res.writeHead(404); res.end(); return; }
  try {
    const body = await readFile(new URL(asset[0], import.meta.url));
    res.writeHead(200, { "Content-Type": asset[1], "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch { res.writeHead(500); res.end(); }
});
server.listen(Number(process.env.DEMO_PORT ?? 3107), "127.0.0.1", () => {
  console.log(`Static demo ready at http://127.0.0.1:${server.address().port}`);
});
