export const PARTNER_LANDING_URL = "https://tirgus.izipizi.lv/fransize";
export type PartnerPlacement = "home" | "footer" | "about" | "header";

/** Marketing only: never render in private, authentication or purchasing flows. */
export function partnerInvitationHref(pathname: string | null, placement: PartnerPlacement, enabled: boolean): string | null {
  if (!enabled || !pathname) return null;
  let path: string;
  try { path = decodeURIComponent(pathname).split(/[?#]/)[0]; } catch { return null; }
  if (!path.startsWith("/") || path.startsWith("//")
    || /^\/fransize(?:\/|$)/.test(path)
    || /^\/(?:admin|dashboard|cart|pay|pasutijums|profils|login|register|auth|update-password|api)(?:\/|$)/.test(path)) return null;
  if (placement === "home" && path !== "/") return null;
  if (placement === "about" && path !== "/par-mums") return null;
  const url = new URL(PARTNER_LANDING_URL);
  url.searchParams.set("utm_source", "tirgus");
  url.searchParams.set("utm_medium", placement === "home" ? "homepage_cta" : placement);
  url.searchParams.set("utm_campaign", "partneri");
  url.searchParams.set("no", "tirgus");
  return url.toString();
}
