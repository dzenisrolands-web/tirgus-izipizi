import { defineConfig } from "@playwright/test";

// No backend, browser, webServer, .env loading, or credentials are required.
globalThis.fetch = async () => { throw new Error("Cabinet tests forbid network access"); };
export default defineConfig({
  testDir: ".", testMatch: "**/*.spec.ts", workers: 1, fullyParallel: false,
  forbidOnly: true, retries: 0, reporter: [["list"]],
  outputDir: "./test-results", timeout: 60_000,
});
