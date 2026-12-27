import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { open, readFile, access } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const directory = resolve(process.argv[2] ?? "");
const relativeTemp = relative(tmpdir(), directory);
if (!relativeTemp || relativeTemp.startsWith("..") || !relativeTemp.startsWith("izipizi-native-cabinet-verify-")) throw new Error("Use an isolated native verification checkout");
const manifest = JSON.parse(await readFile(join(directory, "verification.json"), "utf8"));
if (manifest.production !== false || manifest.synthetic !== true || manifest.checkout !== join(directory, "source")
  || manifest.app !== join(directory, "source/apps/tirgus")
  || manifest.env.NEXT_PUBLIC_SUPABASE_URL !== "https://example.invalid"
  || manifest.env.PARTNER_CABINET_ENABLED !== "false") throw new Error("Invalid isolated fixture manifest");
await access(join(manifest.app, ".next/BUILD_ID"));
const probe = createServer();
await new Promise(done => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = `http://127.0.0.1:${port}`;
const log = await open(join(directory, "native-ui-server.log"), "a");
const server = spawn(process.execPath, [join(manifest.checkout, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: manifest.app, env: manifest.env, stdio: ["ignore", log.fd, log.fd], windowsHide: true,
});
let tests;
const alive = child => child && child.exitCode === null && child.signalCode === null;
const stop = () => { if (alive(tests)) tests.kill(); if (alive(server)) server.kill(); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (!alive(server)) break;
    try {
      if ((await fetch(`${origin}/fransize/kabinets`, { signal: AbortSignal.timeout(2000) })).ok) { ready = true; break; }
    } catch { /* Fresh loopback server startup only. */ }
    await sleep(250);
  }
  if (!ready) throw new Error("Isolated cabinet server did not start");
  console.log(`Native synthetic browser verification: ${origin}`);
  tests = spawn(process.execPath, [
    "--no-wasm-code-gc", join(root, "node_modules/playwright/cli.js"), "test",
    "--config", join(root, "apps/tirgus/tests/partner-cabinet/playwright.config.ts"),
    "--output", join(directory, "browser-results"), "browser.spec.ts",
  ], {
    cwd: root, env: { ...manifest.env, CABINET_UI_BASE_URL: origin,
      CABINET_TEST_LIB_ROOT: join(root, "apps/tirgus/lib/partner-cabinet"),
      CABINET_TEST_MIGRATION: join(root, "supabase/migrations/202612260002_partner_cabinet.sql"),
    }, stdio: "inherit", windowsHide: true,
  });
  const status = await new Promise((done, reject) => { tests.once("error", reject); tests.once("exit", done); });
  if (status !== 0) throw new Error("Synthetic browser verification failed");
} finally {
  const stopped = alive(server) ? new Promise(done => server.once("exit", done)) : Promise.resolve();
  stop();
  await stopped;
  await log.close();
  process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
}
