import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolve4, resolveCname } from "node:dns/promises";
import assert from "node:assert/strict";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(resolve(app, "hosting.json"), "utf8"));
const vercel = JSON.parse(readFileSync(resolve(app, "vercel.json"), "utf8"));
assert.equal(config.domain, "kabinets.izipizi.lv");
assert.equal(config.rootDirectory, "apps/kabinets");
assert.equal(config.repository, "dzenisrolands-web/tirgus-izipizi");
assert.equal(config.productionBranch, "main");
assert.equal(config.nodeVersion, "24.x");
assert.equal(vercel.framework, "nextjs");
assert.equal(vercel.outputDirectory, ".next");
assert.ok(!("alias" in vercel), "Do not automatically assign a live domain from preview config");
const result = {
  configurationValid: true, mode: "inspection-only", writes: false,
  desiredDomain: config.domain, desiredProject: config.projectName,
  rootDirectory: config.rootDirectory, cabinetFeatureReady: false,
  providerProjectVerified: false, tlsAndDomainOwnershipVerified: false,
};
if (process.argv.includes("--dns")) {
  const [addresses, aliases] = await Promise.all([
    resolve4(config.domain).catch(() => []), resolveCname(config.domain).catch(() => []),
  ]);
  result.dns = { addresses, aliases, recordPresent: addresses.length + aliases.length > 0 };
  // DNS alone is not a project binding, TLS or authenticated-feature verification.
  process.exitCode = 2;
}
console.log(JSON.stringify(result, null, 2));
