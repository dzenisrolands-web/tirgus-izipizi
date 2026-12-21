import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { InvoiceTotals, type InvoiceTotalValues } from "../../components/invoice-totals";

const invoice = (): InvoiceTotalValues => ({
  total_gross_cents: 10000, total_commission_cents: 1000,
  commission_vat_rate: 21, commission_vat_cents: 210,
  courier_fee_cents: 350, courier_order_count: 1, total_net_cents: 8440,
});
const render = (value: InvoiceTotalValues) => renderToStaticMarkup(React.createElement(InvoiceTotals, { invoice: value }));

test("invoice totals display stored commission VAT separately without changing payout", () => {
  const value = invoice();
  const before = JSON.stringify(value);
  const html = render(value);
  expect(html).toContain("PVN 21% par komisijas pakalpojumu:");
  for (const amount of ["100.00 €", "10.00 €", "2.10 €", "3.50 €", "84.40 €"]) expect(html).toContain(amount);
  expect(JSON.stringify(value)).toBe(before);
});
test("legacy/product VAT fields cannot replace commission service VAT", () => {
  const value = { ...invoice(), vat_rate: 5, vat_amount_cents: 9999 };
  const html = render(value);
  expect(html).toContain("PVN 21%");
  expect(html).toContain("2.10 €");
  expect(html).not.toContain("PVN 5%");
  expect(html).not.toContain("99.99 €");
});
for (const amount of [0, null, undefined]) {
  test(`zero/missing stored commission VAT is not fabricated: ${String(amount)}`, () => {
    const html = render({ ...invoice(), commission_vat_cents: amount });
    expect(html).not.toContain("par komisijas pakalpojumu:");
    expect(html).toContain("84.40 €");
  });
}
test("missing historical service rate displays the stored VAT without guessing a rate", () => {
  const html = render({ ...invoice(), commission_vat_rate: null });
  expect(html).toContain("PVN par komisijas pakalpojumu:");
  expect(html).not.toContain("PVN 21%");
  expect(html).toContain("2.10 €");
});
test("the displayed payable amount remains the stored historical value", () => {
  const html = render({ ...invoice(), total_net_cents: 8123 });
  expect(html).toContain("81.23 €");
  expect(html).not.toContain("84.40 €");
});
for (const file of ["app/admin/rekini/[id]/page.tsx", "app/dashboard/rekini/[id]/page.tsx"]) {
  test(`${file} uses the canonical shared VAT totals`, () => {
    const source = readFileSync(resolve(__dirname, "../..", file), "utf8");
    expect(source).toContain("<InvoiceTotals invoice={invoice} />");
    const contract = file.startsWith("app/admin/")
      ? readFileSync(resolve(__dirname, "../../lib/invoice/history.ts"), "utf8") : source;
    expect(contract).toContain("commission_vat_rate");
    expect(contract).toContain("commission_vat_cents");
    expect(source).not.toContain("invoice.vat_amount_cents");
    expect(source).not.toContain("invoice.vat_rate");
  });
}
