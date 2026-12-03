/**
 * Marketplace operator constants — SINGLE SOURCE OF TRUTH.
 *
 * Every legal reference to the platform operator (footer, JSON-LD, invoices,
 * emails, legal pages, AI assistant context) must read from here. Do NOT
 * hardcode the operator name, registration number, address or bank details
 * anywhere else in the codebase.
 *
 * Static assets that cannot import TypeScript still duplicate these values and
 * must be updated by hand whenever this file changes:
 *   - email-templates/auth/*.html  (uploaded to Supabase Auth dashboard)
 *   - lib/legal/self-billing-agreement-v*.lv.md
 *
 * LEGAL operator: SIA "Svaigi" — it owns the Paysera account that receives
 * buyer payments, so it issues self-billing invoices and appears in every
 * legal text (footer rekvizīti, terms, privacy, invoices, JSON-LD).
 * BRAND / communication: "tirgus.izipizi.lv" (see `brandName`) — use it in
 * UI copy, emails and marketing; use the legal name only where the law needs it.
 *
 * History: 2026-09-01 the operator was switched to SIA "IziPizi" (migration
 * 0023, prefix TIR-, agreement v2.0); reverted to SIA "Svaigi" on 2026-11-28
 * (migration 0030, prefix SV-, agreement v3.0). Invoices already issued keep
 * their original issuer and number.
 *
 * Source of truth: Lursoft company register + VID PVN register.
 */

export const operatorInfo = {
  /** Public brand used in all communication. */
  brandName: 'tirgus.izipizi.lv',

  legalName: 'Sabiedrība ar ierobežotu atbildību "Svaigi"',
  shortName: 'SIA Svaigi',
  registrationNumber: '40103915568',
  vatNumber: 'LV40103915568',
  isVatRegistered: true,
  vatRate: 21,

  legalAddress: {
    street: 'Margrietas iela 7',
    city: 'Rīga',
    postalCode: 'LV-1046',
    country: 'Latvija',
  },

  contact: {
    phone: '+371 20031552',
    emailGeneral: 'tirgus@izipizi.lv',
    emailComplaints: 'birojs@izipizi.lv',
    website: 'https://tirgus.izipizi.lv',
    publicWebsite: 'https://tirgus.izipizi.lv',
  },

  bank: {
    name: 'AS Citadele banka',
    iban: 'LV08PARX0017085950001',
    bic: 'PARXLV22',
  },

  invoice: {
    /**
     * Prefix for self-billing invoice numbers: `${prefix}YYYY-NNNN`.
     *
     * Must stay in sync with the `next_invoice_number()` Postgres function —
     * see scripts/migrations/0030_operator_back_to_svaigi.sql. Invoices
     * already issued (SV- by SIA Svaigi, TIR- by SIA IziPizi) keep their
     * numbers and must never be renumbered.
     */
    numberPrefix: 'SV-',
  },

  paysera: {
    /**
     * Public Paysera project ID, used by the Quality Sign badge script in the
     * document head. The server-side checkout reads PAYSERA_PROJECT_ID from the
     * environment instead, so the two must point at the same project.
     */
    projectId: '7220050',
  },
} as const;

export function formattedAddress(): string {
  const a = operatorInfo.legalAddress;
  return `${a.street}, ${a.city}, ${a.postalCode}, ${a.country}`;
}

export function invoiceHeader() {
  return {
    name: operatorInfo.legalName,
    regNr: operatorInfo.registrationNumber,
    vatNr: operatorInfo.vatNumber,
    address: formattedAddress(),
    phone: operatorInfo.contact.phone,
    email: operatorInfo.contact.emailGeneral,
    bankName: operatorInfo.bank.name,
    iban: operatorInfo.bank.iban,
    bic: operatorInfo.bank.bic,
  };
}

export function footerRekviziti(): string {
  const o = operatorInfo;
  return [
    o.legalName,
    `Reģ. Nr.: ${o.registrationNumber}`,
    `PVN reģ. Nr.: ${o.vatNumber}`,
    formattedAddress(),
    `Tālr.: ${o.contact.phone}`,
    `E-pasts: ${o.contact.emailGeneral}`,
  ].join(' · ');
}

/**
 * Compact one-liner for transactional email footers.
 * e.g. `tirgus.izipizi.lv · SIA Svaigi · Reģ. nr. 40103915568`
 */
export function emailFooterLine(): string {
  const o = operatorInfo;
  return `${o.brandName} · ${o.shortName} · Reģ. nr. ${o.registrationNumber}`;
}

/**
 * Compact one-liner for the site footer — legal identifiers, no contacts.
 * e.g. `SIA Svaigi · Reģ. Nr. 40103915568 · PVN reģ. Nr. LV40103915568 · Margrietas iela 7, Rīga, LV-1046`
 */
export function siteFooterLine(): string {
  const o = operatorInfo;
  const a = o.legalAddress;
  return [
    o.shortName,
    `Reģ. Nr. ${o.registrationNumber}`,
    `PVN reģ. Nr. ${o.vatNumber}`,
    `${a.street}, ${a.city}, ${a.postalCode}`,
  ].join(' · ');
}
