import { defineConfig } from "@playwright/test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "dummy-publishable";
process.env.SUPABASE_SECRET_KEY = "nonfunctional-tracking-service";
process.env.NEXT_PUBLIC_SITE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED = "false";
process.env.ORDER_TRACKING_SECRET = "nonfunctional-tracking-key-not-for-production";
process.env.ORDER_TRACKING_ENABLED = "true";
process.env.ORDER_TRACKING_SCHEMA_READY = "true";
process.env.ORDER_TRACKING_NOTIFICATIONS_ENABLED = "false";
process.env.ORDER_TRACKING_TEST_EMAILS = "false";
process.env.ORDER_TRACKING_TEST_RECIPIENTS = "";
process.env.PAYSERA_MODE = "test";
for (const key of ["RESEND_API_KEY","EMAIL_FROM","ESTERIA_API_KEY","VAPID_PRIVATE_KEY","CRON_SECRET"]) delete process.env[key];
export default defineConfig({
  testDir: "./tests/tracking", workers: 1, fullyParallel: false,
  reporter: [["list"]], outputDir: "test-results/tracking", timeout: 30_000,
});
