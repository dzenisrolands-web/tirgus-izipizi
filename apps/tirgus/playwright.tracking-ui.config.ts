import { defineConfig, devices } from "@playwright/test";
const env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "dummy-publishable",
  SUPABASE_SECRET_KEY: "nonfunctional-ui-service", NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  ORDER_TRACKING_ENABLED: "false", ORDER_TRACKING_SCHEMA_READY: "false",
  ORDER_TRACKING_NOTIFICATIONS_ENABLED: "false", RESEND_API_KEY: "", VAPID_PRIVATE_KEY: "", ESTERIA_API_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1",
};
export default defineConfig({
  testDir: "./tests/tracking-ui", workers: 1, fullyParallel: false,
  reporter: [["list"]], outputDir: "test-results/tracking-ui", timeout: 60_000,
  use: { ...devices["Desktop Chrome"], channel: "chrome", baseURL: "http://127.0.0.1:3107",
    screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: { command: "node ../../node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3107",
    url: "http://127.0.0.1:3107", reuseExistingServer: false, timeout: 120_000, env },
});
