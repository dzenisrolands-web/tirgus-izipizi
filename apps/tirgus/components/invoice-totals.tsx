export type InvoiceTotalValues = {
  total_gross_cents: number;
  total_commission_cents: number;
  commission_vat_cents?: number | null;
  commission_vat_rate?: number | null;
  courier_fee_cents: number | null;
  courier_order_count: number | null;
  total_net_cents: number;
};

const eur = (cents: number) => (cents / 100).toFixed(2) + " €";

/** Display stored invoice amounts; never infer commission VAT from product VAT. */
export function InvoiceTotals({ invoice }: { invoice: InvoiceTotalValues }) {
  const vat = invoice.commission_vat_cents ?? 0;
  return (
    <div className="border-b border-gray-200 px-8 py-6">
      <div className="ml-auto max-w-sm space-y-1.5 text-sm">
        <div className="flex justify-between text-gray-600">
          <span>Bruto pārdošana:</span>
          <span className="font-mono">{eur(invoice.total_gross_cents)}</span>
        </div>
        <div className="flex justify-between text-amber-700">
          <span>Komisija (bez PVN):</span>
          <span className="font-mono">−{eur(invoice.total_commission_cents)}</span>
        </div>
        {vat > 0 && (
          <div className="flex justify-between text-orange-700 text-xs">
            <span>
              PVN{invoice.commission_vat_rate != null ? ` ${invoice.commission_vat_rate}%` : ""} par komisijas pakalpojumu:
            </span>
            <span className="font-mono">−{eur(vat)}</span>
          </div>
        )}
        {!!invoice.courier_fee_cents && invoice.courier_fee_cents > 0 && (
          <div className="flex justify-between text-gray-600 text-xs">
            <span>Kurjera savakšana ({invoice.courier_order_count ?? 1}× par pasūtījumu à 3,50 €):</span>
            <span className="font-mono">−{eur(invoice.courier_fee_cents)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-gray-200 pt-2 text-base font-extrabold text-gray-900">
          <span>Izmaksājams:</span>
          <span className="font-mono text-green-700">{eur(invoice.total_net_cents)}</span>
        </div>
      </div>
    </div>
  );
}
