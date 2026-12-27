import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const refresh = process.argv.find(arg => arg.startsWith("--refresh="))?.slice("--refresh=".length);
const directory = refresh ? resolve(refresh) : mkdtempSync(join(tmpdir(), "izipizi-native-cabinet-verify-"));
const checkout = join(directory, "source");
if (refresh) {
  const location = relative(tmpdir(), directory);
  const previous = JSON.parse(readFileSync(join(directory, "verification.json"), "utf8"));
  if (!location.startsWith("izipizi-native-cabinet-verify-") || location.startsWith("..")
    || previous.production !== false || previous.synthetic !== true || previous.checkout !== checkout) throw new Error("Unsafe verification refresh");
} else {
  mkdirSync(checkout);
  const archive = join(directory, "source.tar");
  execFileSync("git", ["--no-pager", "archive", "--format=tar", "--output", archive, "HEAD"], { cwd: root });
  execFileSync("tar", ["-xf", archive, "-C", checkout]);
}
const changed = [
  ...execFileSync("git", ["--no-pager", "diff", "--name-only", "--diff-filter=ACMRT", "HEAD"], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/),
  ...execFileSync("git", ["--no-pager", "ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/),
].filter(Boolean);
for (const file of new Set(changed)) {
  if (file.split(/[\\/]/).some(part => ["..", ".git", "node_modules", ".next", "test-results"].includes(part))
    || /(?:^|[\\/])\.env(?:$|\.(?!example$))/.test(file)) throw new Error("Unexpected verification source path");
  const destination = resolve(checkout, file);
  if (!destination.startsWith(checkout + "\\" ) && !destination.startsWith(checkout + "/")) throw new Error("Unsafe source path");
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(resolve(root, file), destination);
}
for (const folder of [checkout, join(checkout, "apps/tirgus")]) {
  for (const file of [".env", ".env.local", ".env.production", ".env.production.local"]) {
    if (existsSync(join(folder, file))) throw new Error("Verification checkout must not contain environment files");
  }
}
if (!refresh) symlinkSync(resolve(root, "node_modules"), join(checkout, "node_modules"), "junction");
const env = {};
for (const key of ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "ProgramFiles", "ProgramFiles(x86)"]) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", CI: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "nonfunctional-cabinet-public",
  SUPABASE_SECRET_KEY: "nonfunctional-cabinet-existing-entry-service",
  NEXT_PUBLIC_SITE_URL: "https://example.invalid", NEXT_PUBLIC_PARTNERS_PAGE_ENABLED: "true",
  FRANCHISE_ENTRY_ENABLED: "true", PARTNER_CABINET_ENABLED: "false",
  IZIPIZI_CABINET_FOUNDATION_PREVIEW: "false", PAYSERA_MODE: "test",
  PAYSERA_PROJECT_ID: "123456", PAYSERA_SIGN_PASSWORD: "nonfunctional-cabinet-signing",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false", ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false",
});
writeFileSync(join(directory, "verification.json"), JSON.stringify({
  production: false, synthetic: true, checkout, app: join(checkout, "apps/tirgus"),
  sources: [...new Set(changed)], env,
}, null, 2));
console.log(`ISOLATED_NATIVE_CABINET=${directory}`);
if (process.argv.includes("--build")) {
  const result = spawnSync(process.execPath, [join(checkout, "node_modules/next/dist/bin/next"), "build", "--webpack"], {
    cwd: join(checkout, "apps/tirgus"), env, stdio: "inherit", windowsHide: true,
  });
  if (result.status !== 0) throw new Error("Isolated native cabinet build failed");
}
