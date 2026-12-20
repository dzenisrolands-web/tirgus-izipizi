/**
 * Fixed platform commission and delivery fees.
 *
 * Every product on tirgus.izipizi.lv uses the same commission rate.
 * Change constants here and they propagate everywhere:
 * product form, checkout, invoices, statistics.
 *
 * ONE formula (commissionBreakdown) is used everywhere — never compute
 * commission as "gross × 15%" directly.
 */

/** Commission rate in percent — applied to the ex-VAT (net of product VAT) price. */
export const COMMISSION_RATE = 15;

/** Fraction form of the rate (0.15). */
export const COMMISSION_FRACTION = COMMISSION_RATE / 100;

/**
 * VAT rate charged by the operator ON ITS COMMISSION SERVICE.
 * The operator is VAT-registered; its commission is a taxable service.
 */
export const COMMISSION_SERVICE_VAT = 21;

/**
 * Full commission breakdown for a product.
 *
 * Commission is 15% of the ex-VAT (net) price.
 * The operator adds 21% VAT on top of that as a taxable service provider.
 *
 * Example (21% product VAT, 10€ price):
 *   exVat         = 10 / 1.21       = 8.26 €
 *   commissionNet = 8.26 × 0.15    = 1.24 €  (operator's net revenue)
 *   commissionVat = 1.24 × 0.21    = 0.26 €  (operator remits to VID)
 *   commissionTotal                = 1.50 €
 *   netToSeller   = 10 - 1.50      = 8.50 €  (= 85%)
 */
export function commissionBreakdown(
  price: number,
  productVatRate: number,
): {
  exVat: number;          // price without product VAT
  commissionNet: number;  // 15% of exVat (operator's net revenue)
  commissionVat: number;  // 21% VAT on commissionNet (operator remits to VID)
  commissionTotal: number; // commissionNet + commissionVat (total deducted from seller)
  netToSeller: number;    // price - commissionTotal
} {
  const exVat    = Math.round(price / (1 + productVatRate / 100) * 100) / 100;
  const cNet     = Math.round(exVat * (COMMISSION_RATE / 100) * 100) / 100;
  const cVat     = Math.round(cNet * (COMMISSION_SERVICE_VAT / 100) * 100) / 100;
  const cTotal   = Math.round((cNet + cVat) * 100) / 100;
  const net      = Math.round((price - cTotal) * 100) / 100;
  return { exVat, commissionNet: cNet, commissionVat: cVat, commissionTotal: cTotal, netToSeller: net };
}

/**
 * Courier pickup fee charged to the seller per order.
 * Applies only when seller uses delivery_mode = 'courier'.
 * Locker mode (seller brings to locker) is free.
 */
export const COURIER_FEE = 3.50;

/** Default product VAT rate when a listing has none stored. */
export const DEFAULT_PRODUCT_VAT = 21;

/** Total commission (net + service VAT) for a gross price. */
export function commissionForPrice(price: number, productVatRate: number = DEFAULT_PRODUCT_VAT): number {
  return commissionBreakdown(price, productVatRate).commissionTotal;
}

/** Net-to-seller for a gross price. */
export function netForPrice(price: number, productVatRate: number = DEFAULT_PRODUCT_VAT): number {
  return commissionBreakdown(price, productVatRate).netToSeller;
}

/**
 * Calculate net-to-seller including optional courier pickup fee.
 * @param price  Order total in EUR
 * @param isCourier  true if seller uses courier pickup mode
 */
export function netForPriceWithDelivery(price: number, isCourier: boolean, productVatRate: number = DEFAULT_PRODUCT_VAT): number {
  return Math.round((netForPrice(price, productVatRate) - (isCourier ? COURIER_FEE : 0)) * 100) / 100;
}

// ─── Order-line snapshot ──────────────────────────────────────────────────────

/**
 * Commission snapshot stored on every order line (orders.items[]) at checkout
 * and by the backfill script. Invoices and statistics read these numbers, so a
 * future rate change never rewrites history.
 */
export type CommissionSnapshot = {
  commission_rate: number;       // platform rate in % (15)
  vat_rate: number;              // product VAT rate in % (0/5/12/21)
  line_gross_cents: number;      // unit price × quantity
  commission_net_cents: number;  // operator's net revenue
  commission_vat_cents: number;  // 21% service VAT on commission
  commission_cents: number;      // total deducted from seller
  net_cents: number;             // gross − commission (before courier fee)
};

export function commissionSnapshot(
  unitPrice: number,
  quantity: number,
  productVatRate: number = DEFAULT_PRODUCT_VAT,
): CommissionSnapshot {
  const grossCents = Math.round(Number(unitPrice) * 100) * Number(quantity);
  const cb = commissionBreakdown(grossCents / 100, productVatRate);
  const netC = Math.round(cb.commissionNet * 100);
  const vatC = Math.round(cb.commissionVat * 100);
  return {
    commission_rate: COMMISSION_RATE,
    vat_rate: productVatRate,
    line_gross_cents: grossCents,
    commission_net_cents: netC,
    commission_vat_cents: vatC,
    commission_cents: netC + vatC,
    net_cents: grossCents - netC - vatC,
  };
}

/** Read a stored snapshot from an order item, or compute it if missing. */
export function lineCommission(item: {
  price: number;
  quantity: number;
  commission_rate?: number | null;
  vat_rate?: number | null;
  commission_cents?: number | null;
  commission_net_cents?: number | null;
  commission_vat_cents?: number | null;
  net_cents?: number | null;
  line_gross_cents?: number | null;
}): CommissionSnapshot {
  if (
    item.commission_cents != null &&
    item.commission_net_cents != null &&
    item.commission_vat_cents != null &&
    item.net_cents != null &&
    item.line_gross_cents != null
  ) {
    return {
      commission_rate: item.commission_rate ?? COMMISSION_RATE,
      vat_rate: item.vat_rate ?? DEFAULT_PRODUCT_VAT,
      line_gross_cents: item.line_gross_cents,
      commission_net_cents: item.commission_net_cents,
      commission_vat_cents: item.commission_vat_cents,
      commission_cents: item.commission_cents,
      net_cents: item.net_cents,
    };
  }
  return commissionSnapshot(item.price, item.quantity, item.vat_rate ?? DEFAULT_PRODUCT_VAT);
}

// ─── PVN (VAT) helpers ────────────────────────────────────────────────────────

/**
 * Latvian VAT rates available for sellers.
 * 5%  — reduced (certain basic food products, fresh produce)
 * 12% — reduced (medicines, printed books, some food)
 * 21% — standard rate
 */
export const VAT_RATES = [5, 12, 21] as const;
export type VatRate = typeof VAT_RATES[number];

/**
 * Extract VAT amount from a VAT-inclusive price.
 * vatAmount = price × rate / (100 + rate)
 */
export function vatAmountFromInclusive(price: number, vatRate: number): number {
  if (vatRate === 0) return 0;
  return Math.round(price * vatRate / (100 + vatRate) * 100) / 100;
}

/** Price without VAT (ex-VAT) from a VAT-inclusive price. */
export function exVatPrice(price: number, vatRate: number): number {
  if (vatRate === 0) return price;
  return Math.round(price / (1 + vatRate / 100) * 100) / 100;
}

/** Seller-side breakdown for a gross price at a given product VAT rate. */
export function sellerNetWithVat(
  price: number,
  vatRate: number,
): { exVat: number; vatAmount: number; commission: number; net: number } {
  const cb = commissionBreakdown(price, vatRate);
  return {
    exVat: exVatPrice(price, vatRate),
    vatAmount: vatAmountFromInclusive(price, vatRate),
    commission: cb.commissionTotal,
    net: cb.netToSeller,
  };
}
