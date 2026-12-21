import type { SupabaseClient } from "@supabase/supabase-js";

export const invoiceReadHeaders = { "Cache-Control": "private, no-store", Vary: "Authorization" };
const SUMMARY = "id,invoice_number,seller_id,seller_legal_name,period_start,period_end,total_gross_cents,total_commission_cents,commission_vat_cents,total_net_cents,status,generated_at,paid_at";
const DETAIL = `${SUMMARY},commission_vat_rate,courier_fee_cents,courier_order_count,seller_reg_number,seller_vat_number,seller_legal_address,seller_bank_name,seller_bank_iban`;
const LINES = "id,invoice_id,order_number,order_date,product_title,quantity,unit,unit_price_cents,line_gross_cents,commission_rate,commission_cents,net_cents,line_order";
const PAGE_SIZE = 200;
const MAX_ROWS = 10000;
const project = <T>(row: object, columns: string): T => Object.fromEntries(
  columns.split(",").map(column => [column, (row as Record<string, unknown>)[column]]),
) as T;

export type InvoiceSummary = {
  id: string; invoice_number: string; seller_id: string | null; seller_legal_name: string | null;
  period_start: string; period_end: string; total_gross_cents: number;
  total_commission_cents: number; commission_vat_cents: number | null; total_net_cents: number;
  status: string; generated_at: string; paid_at: string | null;
};
export type InvoiceDetail = InvoiceSummary & {
  commission_vat_rate: number | null; courier_fee_cents: number | null; courier_order_count: number | null;
  seller_reg_number: string | null; seller_vat_number: string | null; seller_legal_address: string | null;
  seller_bank_name: string | null; seller_bank_iban: string | null;
};
export type InvoiceLine = {
  id: string; invoice_id: string; order_number: string; order_date: string; product_title: string;
  quantity: number; unit: string | null; unit_price_cents: number; line_gross_cents: number;
  commission_rate: number; commission_cents: number; net_cents: number; line_order: number;
};

/** Caller must have verified superadmin metadata. Do not join to current sellers. */
export async function readInvoiceHistory(db: SupabaseClient): Promise<InvoiceSummary[]> {
  const rows: InvoiceSummary[] = [];
  let expected: number | null = null;
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const result = await db.from("invoices").select(SUMMARY, { count: "exact" })
      .order("generated_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (result.error || !Array.isArray(result.data) || !Number.isSafeInteger(result.count)
      || result.count! < 0 || result.count! > MAX_ROWS || (expected !== null && result.count !== expected)) {
      throw new Error("Invoice history unavailable");
    }
    expected = result.count;
    rows.push(...result.data.map(row => project<InvoiceSummary>(row, SUMMARY)));
    if (rows.length === expected && new Set(rows.map(row => row.id)).size === expected) return rows;
    if (result.data.length !== PAGE_SIZE || rows.length >= expected!) break;
  }
  throw new Error("Incomplete invoice history");
}

export async function readInvoiceDetail(db: SupabaseClient, id: string) {
  const header = await db.from("invoices").select(DETAIL).eq("id", id).maybeSingle();
  if (header.error) throw new Error("Invoice unavailable");
  if (!header.data) return null;
  const invoice = project<InvoiceDetail>(header.data, DETAIL);
  if (invoice.id !== id) throw new Error("Unexpected invoice");
  const lines: InvoiceLine[] = [];
  let expected: number | null = null;
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const result = await db.from("invoice_lines").select(LINES, { count: "exact" }).eq("invoice_id", id)
      .order("line_order").order("id").range(from, from + PAGE_SIZE - 1);
    if (result.error || !Array.isArray(result.data) || !Number.isSafeInteger(result.count)
      || result.count! < 0 || result.count! > MAX_ROWS || (expected !== null && result.count !== expected)
      || result.data.some(line => line.invoice_id !== id)) throw new Error("Invoice lines unavailable");
    expected = result.count;
    lines.push(...result.data.map(row => project<InvoiceLine>(row, LINES)));
    if (lines.length === expected && new Set(lines.map(line => line.id)).size === expected) return { invoice, lines };
    if (result.data.length !== PAGE_SIZE || lines.length >= expected!) break;
  }
  throw new Error("Incomplete invoice lines");
}
