import { defineConfig } from "@playwright/test";
import tracking from "./playwright.tracking.config";

// Local synthetic verification only. No dotenv loading, dev server or real keys.
process.env.PAYSERA_PROJECT_ID = "123456";
process.env.PAYSERA_SIGN_PASSWORD = "nonfunctional-finance-signing";
for (const name of [
  "SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "DATABASE_URL",
  "IZP_SUPABASE_URL", "IZP_SUPABASE_ANON_KEY", "IZP_SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY", "EMAIL_FROM", "EMAIL_REPLY_TO", "ESTERIA_API_KEY",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET",
]) delete process.env[name];

// Each networked test must explicitly install its fixture and restore this guard.
// Push transport in the connected workflow is injected, not a real HTTPS send.
globalThis.fetch = async () => { throw new Error("Verification requires an explicit offline fetch fixture"); };

export default defineConfig({
  ...tracking,
  testDir: "./tests",
  testMatch: [
    "**/finance/*.spec.ts", "**/tracking/*.spec.ts", "**/tracking/*.spec.tsx",
    "**/order-verification/*.spec.ts",
    "**/partners/*.spec.ts", "**/partners/*.spec.tsx",
  ],
  workers: 1, fullyParallel: false, forbidOnly: true, retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/order-verification/results.json" }]],
  outputDir: "test-results/order-verification/artifacts",
});
