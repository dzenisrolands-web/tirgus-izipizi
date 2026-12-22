import { defineConfig } from "@playwright/test";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "nonfunctional-franchise-public";
process.env.SUPABASE_SECRET_KEY = "nonfunctional-franchise-service";
process.env.NEXT_PUBLIC_SITE_URL = "https://example.invalid";
process.env.FRANCHISE_ENTRY_ENABLED = "true";
for (const key of ["RESEND_API_KEY","EMAIL_FROM","ESTERIA_API_KEY","VAPID_PRIVATE_KEY","CRON_SECRET"]) delete process.env[key];
globalThis.fetch = async () => { throw new Error("Franchise tests require an explicit offline backend."); };

export default defineConfig({
  testDir: "./tests/franchise", workers: 1, fullyParallel: false, forbidOnly: true, retries: 0,
  reporter: [["list"]], outputDir: "test-results/franchise", timeout: 30_000,
});
