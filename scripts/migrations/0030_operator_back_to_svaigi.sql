-- Migration 0030: Operator back to SIA "Svaigi" (reverts 0023 numbering)
-- Run this in Supabase SQL Editor. Idempotent — safe to re-run.
-- Date: 2026-11-28
--
-- Decision: the legal operator of tirgus.izipizi.lv stays SIA "Svaigi"
-- (Paysera payments go to its account); the brand "tirgus.izipizi.lv" is used
-- in communication. See lib/operator-info.ts.
--
-- Scope:
--   1. New self-billing invoices are numbered with the SIA "Svaigi" prefix
--      `SV-` again, CONTINUING the existing SV- sequence for the year
--      (invoice_sequence is keyed by (prefix, year) since 0023).
--   2. Invoices already issued are NOT touched: SV- = SIA "Svaigi",
--      TIR- = SIA "IziPizi". Never renumber them.
--   3. Self-billing consent: versions 1.0 (Svaigi) and 3.0 (Svaigi) are valid;
--      2.0 (IziPizi) must be re-accepted — enforced in lib/legal/self-billing.ts.

-- The prefix here MUST match operatorInfo.invoice.numberPrefix.
CREATE OR REPLACE FUNCTION next_invoice_number()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  px        text := 'SV-';
  cy        integer := EXTRACT(YEAR FROM now())::integer;
  next_num  integer;
BEGIN
  INSERT INTO invoice_sequence (prefix, year, last_number)
  VALUES (px, cy, 1)
  ON CONFLICT (prefix, year) DO UPDATE
    SET last_number = invoice_sequence.last_number + 1
  RETURNING last_number INTO next_num;
  RETURN px || cy || '-' || LPAD(next_num::text, 4, '0');
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- SANITY CHECKS (read-only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Current counters per prefix:
--   SELECT * FROM invoice_sequence ORDER BY prefix, year;
--
-- Invoices issued under SIA "IziPizi" (keep as-is):
--   SELECT invoice_number, seller_legal_name, status FROM invoices
--   WHERE invoice_number LIKE 'TIR-%' ORDER BY invoice_number;
--
-- Sellers who accepted v2.0 (IziPizi) and must re-accept v3.0:
--   SELECT id, legal_name, self_billing_agreement_version FROM sellers
--   WHERE self_billing_agreed = true AND self_billing_agreement_version = '2.0';
