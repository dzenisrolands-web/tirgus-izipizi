/**
 * Self-billing agreement versioning.
 *
 * The agreement binds the seller to a specific operator legal entity, so any
 * change of operator requires a new version and fresh consent from every
 * seller. Consent is stored on `sellers.self_billing_agreement_version`.
 *
 * Version history:
 *   1.0 — 2026-04-29 — operator SIA "Svaigi"
 *   2.0 — 2026-09-01 — operator SIA "IziPizi" (lib/legal/self-billing-agreement-v2.lv.md)
 *   3.0 — 2026-11-28 — operator back to SIA "Svaigi" (lib/legal/self-billing-agreement-v3.lv.md)
 */

export const SELF_BILLING_VERSION = "3.0";

/** ISO date the current version takes effect. */
export const SELF_BILLING_EFFECTIVE_DATE = "2026-11-28";

/**
 * Versions whose consent still authorises the CURRENT operator (SIA "Svaigi")
 * to issue invoices in the seller's name. 1.0 named the same legal entity with
 * substantively the same terms, so it stays valid; 2.0 named SIA "IziPizi" and
 * must be re-accepted.
 */
export const VALID_SELF_BILLING_VERSIONS: readonly string[] = ["1.0", SELF_BILLING_VERSION];

/**
 * True when the seller's stored consent was given to a different operator
 * and therefore has to be collected again.
 */
export function needsReconsent(storedVersion: string | null | undefined): boolean {
  if (!storedVersion) return false; // never consented — normal first-time flow
  return !VALID_SELF_BILLING_VERSIONS.includes(storedVersion);
}
