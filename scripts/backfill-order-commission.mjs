/**
 * Backfill the fixed-commission snapshot onto every existing order line.
 *
 *   node scripts/backfill-order-commission.mjs           → DRY RUN (read-only report)
 *   node scripts/backfill-order-commission.mjs --apply   → writes changes (backup first)
 *
 * For each orders.items[] line it sets:
 *   commission_rate, vat_rate, line_gross_cents,
 *   commission_net_cents, commission_vat_cents, commission_cents, net_cents
 * using EXACTLY the formula in lib/commission.ts (commissionSnapshot).
 *
 * Already-issued invoices are NOT modified (self-billing invoices must not be
 * silently changed). The report lists invoices whose stored totals differ from
 * the recalculated lines so they can be corrected with a credit note.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SECRET_KEY in .env.local.
 */

import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { createClient } from "@supabase/supabase-js";

// ─── keep in sync with lib/commission.ts ─────────────────────────────────────
const COMMISSION_RATE = 15;
const COMMISSION_SERVICE_VAT = 21;
const DEFAULT_PRODUCT_VAT = 21;
const r2 = (x) => Math.round(x * 100) / 100;
function commissionSnapshot(unitPrice, quantity, vat) {
  const grossCents = Math.round(Number(unitPrice) * 100) * Number(quantity);
  const price = grossCents / 100;
  const exVat = r2(price / (1 + vat / 100));
  const cNet = r2(exVat * (COMMISSION_RATE / 100));
  const cVat = r2(cNet * (COMMISSION_SERVICE_VAT / 100));
  const netC = Math.round(cNet * 100);
  const vatC = Math.round(cVat * 100);
  return {
    commission_rate: COMMISSION_RATE,
    vat_rate: vat,
    line_gross_cents: grossCents,
    commission_net_cents: netC,
    commission_vat_cents: vatC,
    commission_cents: netC + vatC,
    net_cents: grossCents - netC - vatC,
  };
}
const SNAP_KEYS = Object.keys(commissionSnapshot(1, 1, 21));

// ─── env ─────────────────────────────────────────────────────────────────────
function loadEnv(path) {
  try {
    const env = {};
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([^#=]+)=(.*)$/);
      if (m) env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
    }
    return env;
  } catch {
    return {};
  }
}
const env = loadEnv(".env.local");
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY;
if (!URL_ || !KEY) {
  console.error("Trūkst NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY failā .env.local");
  process.exit(1);
}
const APPLY = process.argv.includes("--apply");
const sb = createClient(URL_, KEY);
const eur = (c) => (c / 100).toFixed(2) + " €";

// ─── load ────────────────────────────────────────────────────────────────────
const orders = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await sb
    .from("orders")
    .select("id, order_number, payment_status, paid_at, created_at, items")
    .order("created_at")
    .range(from, from + 999);
  if (error) throw error;
  orders.push(...data);
  if (data.length < 1000) break;
}

const listingIds = new Set();
for (const o of orders) for (const it of o.items ?? []) if (it.id) listingIds.add(it.id);
const vatById = new Map();
const ids = [...listingIds];
for (let i = 0; i < ids.length; i += 200) {
  const { data, error } = await sb.from("listings").select("id, vat_rate").in("id", ids.slice(i, i + 200));
  if (error) throw error;
  for (const l of data) vatById.set(l.id, l.vat_rate);
}

// ─── compute ─────────────────────────────────────────────────────────────────
const stats = {
  orders: orders.length,
  ordersChanged: 0,
  paidOrdersChanged: 0,
  lines: 0,
  linesChanged: 0,
  linesNoRate: 0,
  linesRateNot15: 0,
  linesNoVat: 0,
  linesVatFromListing: 0,
  linesVatDefault21: 0,
  linesNoSeller: 0,
};
let paidCommissionOld = 0; // what statistics used to show: 15% of gross
let paidCommissionNew = 0; // correct formula
let paidNetNew = 0;
const updates = [];
const byStatus = {};

for (const o of orders) {
  let changed = false;
  const newItems = (o.items ?? []).map((it) => {
    stats.lines++;
    if (it.commission_rate == null) stats.linesNoRate++;
    else if (Number(it.commission_rate) !== COMMISSION_RATE) stats.linesRateNot15++;
    if (!it.seller_id) stats.linesNoSeller++;
    let vat = it.vat_rate;
    if (vat == null) {
      stats.linesNoVat++;
      const lv = it.id ? vatById.get(it.id) : null;
      if (lv != null) { vat = Number(lv); stats.linesVatFromListing++; }
      else { vat = DEFAULT_PRODUCT_VAT; stats.linesVatDefault21++; }
    }
    const snap = commissionSnapshot(it.price ?? 0, it.quantity ?? 1, Number(vat));
    const differs = SNAP_KEYS.some((k) => it[k] == null || Number(it[k]) !== snap[k]);
    if (differs) { stats.linesChanged++; changed = true; }
    if (o.payment_status === "paid") {
      paidCommissionOld += Math.round(snap.line_gross_cents * 0.15);
      paidCommissionNew += snap.commission_cents;
      paidNetNew += snap.net_cents;
    }
    return { ...it, ...snap };
  });
  if (changed) {
    stats.ordersChanged++;
    byStatus[o.payment_status ?? "null"] = (byStatus[o.payment_status ?? "null"] ?? 0) + 1;
    if (o.payment_status === "paid") stats.paidOrdersChanged++;
    updates.push({ id: o.id, order_number: o.order_number, oldItems: o.items, newItems });
  }
}

// Invoices whose stored lines differ from the recalculated formula (info only)
const { data: invoices } = await sb
  .from("invoices")
  .select("id, invoice_number, status, seller_legal_name, total_commission_cents, commission_vat_cents, total_net_cents");
const { data: invLines } = await sb
  .from("invoice_lines")
  .select("invoice_id, line_gross_cents, vat_rate, commission_cents");
const invDiff = [];
for (const inv of invoices ?? []) {
  const lines = (invLines ?? []).filter((l) => l.invoice_id === inv.id);
  let stored = 0, recalc = 0;
  for (const l of lines) {
    stored += l.commission_cents;
    recalc += commissionSnapshot(l.line_gross_cents / 100, 1, Number(l.vat_rate ?? DEFAULT_PRODUCT_VAT)).commission_cents;
  }
  if (Math.abs(stored - recalc) > 2) invDiff.push({ ...inv, stored, recalc });
}

// ─── report ──────────────────────────────────────────────────────────────────
console.log("\n=== KOMISIJAS PĀRRĒĶINS —", APPLY ? "APPLY" : "DRY RUN (nekas netiek mainīts)", "===\n");
console.log(`Pasūtījumi kopā:                 ${stats.orders}`);
console.log(`  tiks atjaunināti:              ${stats.ordersChanged}`);
console.log(`    no tiem apmaksāti:           ${stats.paidOrdersChanged}`);
console.log(`    pēc maksājuma statusa:       ${JSON.stringify(byStatus)}`);
console.log(`Pasūtījumu rindas kopā:          ${stats.lines}`);
console.log(`  tiks atjauninātas:             ${stats.linesChanged}`);
console.log(`  bez komisijas likmes:          ${stats.linesNoRate}`);
console.log(`  ar likmi ≠ 15%:                ${stats.linesRateNot15}`);
console.log(`  bez PVN likmes:                ${stats.linesNoVat} (no produkta: ${stats.linesVatFromListing}, pieņemts 21%: ${stats.linesVatDefault21})`);
console.log(`  bez seller_id:                 ${stats.linesNoSeller}`);
console.log(`\nApmaksātie pasūtījumi — komisija:`);
console.log(`  līdz šim statistikā (15% no bruto): ${eur(paidCommissionOld)}`);
console.log(`  pēc pareizās formulas:              ${eur(paidCommissionNew)}  (starpība ${eur(paidCommissionNew - paidCommissionOld)})`);
console.log(`  ražotājiem neto:                    ${eur(paidNetNew)}`);
console.log(`\nIzrakstītie rēķini: ${(invoices ?? []).length} — NETIEK mainīti.`);
if (invDiff.length) {
  console.log(`  ${invDiff.length} rēķinos komisija atšķiras no formulas (vajadzīgs kredītrēķins):`);
  for (const d of invDiff) console.log(`   - ${d.invoice_number} [${d.status}] ${d.seller_legal_name ?? ""}: ${eur(d.stored)} → ${eur(d.recalc)}`);
} else {
  console.log("  Visi rēķini atbilst formulai.");
}

if (!APPLY) {
  console.log("\nLai ierakstītu izmaiņas: node scripts/backfill-order-commission.mjs --apply\n");
  process.exit(0);
}

// ─── apply ───────────────────────────────────────────────────────────────────
mkdirSync("scripts/backups", { recursive: true });
const backupPath = `scripts/backups/order-items-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(backupPath, JSON.stringify(updates.map((u) => ({ id: u.id, items: u.oldItems })), null, 2));
console.log(`\nRezerves kopija: ${backupPath}`);

let ok = 0, fail = 0;
for (const u of updates) {
  const { error } = await sb.from("orders").update({ items: u.newItems }).eq("id", u.id);
  if (error) { fail++; console.error(`  ✗ ${u.order_number}: ${error.message}`); }
  else ok++;
}
console.log(`Atjaunināti ${ok} pasūtījumi, kļūdas: ${fail}\n`);
