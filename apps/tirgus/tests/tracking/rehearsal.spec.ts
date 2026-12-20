import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const folder = resolve(__dirname, "../../../../supabase/deployments/order-tracking/rehearsal");
const script = resolve(folder, "local.mjs");
test("local rehearsal help does not require Docker or create a database", () => {
  const result = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("No cloud resources or production DB writes");
  expect(result.stdout).toContain("NOT a production-schema clone");
});
test("rehearsal readiness check never claims an imported schema or executed migration", () => {
  const result = spawnSync(process.execPath, [script, "check"], { encoding: "utf8", timeout: 60_000 });
  expect([0, 2]).toContain(result.status);
  const readiness = JSON.parse(result.stdout);
  expect(readiness.sourceSchemaImported).toBe("not_checked");
  expect(readiness.migrationExecuted).toBe(false);
  if (readiness.canStart) expect(readiness.localDockerEndpoint).toBe(true);
});
test("unknown rehearsal actions fail instead of accepting a remote target or SQL command", () => {
  const result = spawnSync(process.execPath, [script, "--remote=production"], { encoding: "utf8" });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("Unknown action");
});
test("rehearsal configuration isolates networking and preserves its volume on stop", () => {
  const compose = readFileSync(resolve(folder, "compose.yaml"), "utf8");
  const runner = readFileSync(script, "utf8");
  expect(compose).toContain("image: postgres:17.6");
  expect(compose).toContain("network_mode: none");
  expect(compose).not.toMatch(/^\s*ports:/m);
  expect(runner).toContain("assertLocalBaseline()");
  expect(runner).toContain("Refusing to overwrite existing public/auth tables");
  expect(runner).toContain("schema-only export");
  expect(runner).toContain("schema_sha256");
  expect(runner).not.toContain('"--volumes"');
  expect(runner).not.toMatch(/supabase.*(?:db push|db reset|projects create|branches create)/);
});
