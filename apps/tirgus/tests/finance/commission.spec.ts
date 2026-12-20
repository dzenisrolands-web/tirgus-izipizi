import { test, expect } from "@playwright/test";
import {
  commissionBreakdown, commissionForPrice, commissionSnapshot, lineCommission,
  netForPrice, netForPriceWithDelivery, sellerNetWithVat,
} from "../../lib/commission";
import { normalizeCheckoutItems, orderItemSnapshot, type CheckoutListing } from "../../lib/checkout-items";
import { periodForDate, previousPeriod } from "../../lib/invoice/period";

for (const [vat, total] of [[0, 182], [5, 173], [12, 162], [21, 150]]) {
  test(`all finance helpers agree for 10 EUR and ${vat}% product VAT`, () => {
    const snapshot = commissionSnapshot(10, 1, vat);
    expect(snapshot.commission_cents).toBe(total);
    expect(commissionForPrice(10, vat)).toBe(total / 100);
    expect(netForPrice(10, vat)).toBe((1000 - total) / 100);
    expect(sellerNetWithVat(10, vat).commission).toBe(total / 100);
    expect(sellerNetWithVat(10, vat).net).toBe((1000 - total) / 100);
    expect(commissionBreakdown(10, vat).commissionTotal).toBe(total / 100);
    expect(snapshot.commission_net_cents + snapshot.commission_vat_cents).toBe(total);
    expect(snapshot.net_cents + total).toBe(snapshot.line_gross_cents);
  });
}

test("quantities use integer unit cents and one line-level rounding", () => {
  const snapshot = commissionSnapshot(4.35, 3, 5);
  expect(snapshot.line_gross_cents).toBe(1305);
  expect(lineCommission({ price: 4.35, quantity: 3, vat_rate: 5 })).toEqual(snapshot);
  expect(netForPriceWithDelivery(10, true, 5)).toBe(4.77);
  expect(netForPriceWithDelivery(10, false, 5)).toBe(8.27);
});

test("historical complete snapshots and their commission rate are not recalculated", () => {
  const stored = {
    ...commissionSnapshot(10, 1, 5), commission_rate: 10,
    commission_net_cents: 95, commission_vat_cents: 20, commission_cents: 115, net_cents: 885,
  };
  expect(lineCommission({ price: 999, quantity: 9, ...stored })).toEqual(stored);
});

test("partial snapshots use one complete formula, not mixed old and new amounts", () => {
  expect(lineCommission({ price: 10, quantity: 1, vat_rate: 12, commission_cents: 1 }))
    .toEqual(commissionSnapshot(10, 1, 12));
});

const listing = (vat_rate: number | null = 5): CheckoutListing => ({
  id: "listing", title: "Product", price: 10, quantity: 20, unit: "gab.",
  seller_id: "seller", status: "active", variants: [], vat_rate,
});
test("canonical checkout persists server VAT and all finance fields with real listing identity", () => {
  const [item] = normalizeCheckoutItems([{ id: "listing", quantity: 2 }], [listing()]);
  const snapshot = orderItemSnapshot(item);
  expect(snapshot).toMatchObject({
    id: "listing", listing_id: "listing", seller_id: "seller",
    ...commissionSnapshot(10, 2, 5),
  });
  expect(snapshot.cart_item_id).toBe(item.id);
});

test("variant prices inherit the listing VAT rather than a client-supplied rate", () => {
  const [item] = normalizeCheckoutItems([{ id: "variant", quantity: 2 }], [{
    ...listing(12), variants: [{ id: "variant", title: "Large", price: 4.35, quantity: 5 }],
  }]);
  expect(orderItemSnapshot(item)).toMatchObject(commissionSnapshot(4.35, 2, 12));
});

test("null VAT defaults to 21%, while invalid catalog VAT fails closed", () => {
  const [item] = normalizeCheckoutItems([{ id: "listing", quantity: 1 }], [listing(null)]);
  expect(orderItemSnapshot(item).vat_rate).toBe(21);
  expect(() => normalizeCheckoutItems([{ id: "listing", quantity: 1 }], [listing(99)])).toThrow();
});

test("accounting periods include the final millisecond and roll January into December", () => {
  const end = periodForDate(new Date("2026-12-15T23:59:59.999Z")).end;
  expect(end.toISOString()).toBe("2026-12-15T23:59:59.999Z");
  const previous = previousPeriod(new Date("2027-01-01T00:00:00Z"));
  expect(previous.label).toBe("2026-12 (16.–31.)");
  expect(previous.end.toISOString()).toBe("2026-12-31T23:59:59.999Z");
});
