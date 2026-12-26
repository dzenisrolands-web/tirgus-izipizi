import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/foundation",
  workers: 1, fullyParallel: false, forbidOnly: true, retries: 0,
  timeout: 30_000,
  reporter: [["list"]],
  outputDir: "./test-results/foundation",
});
