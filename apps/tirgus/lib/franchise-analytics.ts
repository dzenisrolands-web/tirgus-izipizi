import { hasConsent } from "./cookie-consent";
import { syncAnalyticsConsent } from "./analytics-consent";
import type { FranchisePlacement } from "./franchise-attribution";

/** Fixed event names and whitelisted parameters only; never pass contact or session data. */
export function trackFranchiseClick(placement: FranchisePlacement) {
  if (!["home", "footer", "about"].includes(placement) || typeof window === "undefined" || !hasConsent("analytics")) return;
  syncAnalyticsConsent();
  (window as Window & { gtag?: (...args: unknown[]) => void }).gtag?.("event", "fransize_click", { placement });
}

export function trackFranchiseSubmission() {
  if (typeof window === "undefined" || !hasConsent("analytics")) return;
  syncAnalyticsConsent();
  (window as Window & { gtag?: (...args: unknown[]) => void }).gtag?.("event", "fransize_pieteikums");
}
