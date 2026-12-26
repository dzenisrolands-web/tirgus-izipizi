import type {
  AdminFoundationData, CabinetLocker, CabinetProfile, CabinetReservation,
  CabinetShare, PartnerFoundationData,
} from "./cabinet-contract";

/** Intentionally fictional. Never used as fallback for missing real partner records. */
const profiles: readonly CabinetProfile[] = [
  {
    id: "demo-partner-a", displayName: "Demonstrācijas partneris A", email: "partner-a@example.invalid",
    partnerType: "company", companyName: "Parauga uzņēmums A", phone: "Nav īsta tālruņa", address: "Parauga adrese",
    status: "approved", idVerified: true, ndaSignedOn: "2026-01-01",
    bank: { maskedIban: null, verification: "unavailable" },
  },
  {
    id: "demo-partner-b", displayName: "Demonstrācijas partneris B", email: "partner-b@example.invalid",
    partnerType: "person", companyName: null, phone: "Nav īsta tālruņa", address: "Parauga adrese",
    status: "pending", idVerified: false, ndaSignedOn: null,
    bank: { maskedIban: null, verification: "unavailable" },
  },
];
const lockers: readonly CabinetLocker[] = [
  { id: "demo-locker-a", name: "Demonstrācijas punkts A", city: "Paraugu pilsēta", status: "operating",
    inventory: "unverified", totalShareBps: 5000, availableShareBps: null, pricePerPercentCents: "40000", palletPlaces: 4 },
  { id: "demo-locker-b", name: "Demonstrācijas punkts B", city: "Paraugu pilsēta", status: "planned",
    inventory: "unverified", totalShareBps: null, availableShareBps: null, pricePerPercentCents: null, palletPlaces: null },
];
const shares: readonly CabinetShare[] = [
  { id: "demo-share-a", partnerId: profiles[0].id, lockerId: lockers[0].id,
    shareBps: 1500, investmentCents: "600000", startOn: "2026-01-01", endOn: "2035-12-31", contractNumber: "PARAUGS-L-001" },
];
const reservations: readonly CabinetReservation[] = [
  { id: "demo-reservation-a", number: "PARAUGS-R-001", partnerId: profiles[0].id, lockerId: lockers[0].id,
    shareBps: 500, status: "invoiced", netCents: "200000", vatCents: "42000", grossCents: "242000",
    receivedCents: "121000", expiresAt: null, contractNumber: "PARAUGS-L-002", invoiceNumber: "PARAUGS-REK-001" },
];
const months: AdminFoundationData["months"] = [
  { month: "2026-11", lockerId: lockers[0].id, status: "complete", netRevenueCents: "100000", partnerRevenueCents: "15000", parcels: 25 },
  { month: "2026-12", lockerId: lockers[0].id, status: "missing", netRevenueCents: null, partnerRevenueCents: null, parcels: null },
];
const payouts: AdminFoundationData["payouts"] = [
  { id: "demo-payout-a", partnerId: profiles[0].id, periodStart: "2026-01-01", periodEnd: "2026-06-30",
    status: "incomplete", amountCents: null, vatCents: null, bankVerified: false },
];

export function getPartnerFoundationFixture(): PartnerFoundationData {
  return {
    mode: "fixture", commandsEnabled: false, profile: profiles[0], lockers,
    shares: shares.filter(row => row.partnerId === profiles[0].id),
    reservations: reservations.filter(row => row.partnerId === profiles[0].id), months,
    payouts: payouts.filter(row => row.partnerId === profiles[0].id),
  };
}

export function getAdminFoundationFixture(): AdminFoundationData {
  return {
    mode: "fixture", commandsEnabled: false, profiles, lockers, shares, reservations, months, payouts,
    settings: { holdDays: 7, vatBps: 2100, pendingMaxActive: 3, openingBalancesReconciled: false },
    audit: [{ id: "demo-audit-a", at: "2026-11-30T12:00:00Z", actorLabel: "Demonstrācijas admins",
      actionLabel: "Parauga mēneša datu skats", objectLabel: lockers[0].name }],
  };
}
