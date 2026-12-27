import { PARTNER_CABINET_VERSION, type Scope, type Snapshot } from "./contract";
import { isRecord, UUID } from "./validation";

const fields = {
  profile: "id revision fullName email phone city partnerType companyName companyRegNo address vatPayer vatNo status idVerified idMethod ndaSignedOn iban maskedIban ibanRedacted bankRevision bankVerifiedRevision bankChangedAt applicationId applicationRevision",
  lockers: "id revision name city address description externalId status active forSale openingBalanceVerified shareTotalBps availableBps pricePerPercentCents minShareBps palletPlaces palletPriceCents compartments photoPath",
  extras: "id lockerId kind places priceCents active",
  shares: "id revision partnerId lockerId shareBps investmentCents startOn endOn contractNo status reservationId",
  reservations: "id revision number partnerId lockerId shareBps pricePerPercentCents netCents vatBps vatCents grossCents receivedCents status expiresAt contractNo contractOn startOn endOn invoiceNo invoiceOn dueOn paidOn shareId note cancelReason",
  payments: "id reservationId amountCents paidOn reference createdAt",
  months: "id revision lockerId month complete dataUntil parcels parcelRevenueCents palletsRented palletPriceCents storageRevenueCents extrasRevenueCents otherRevenueCents totalRevenueCents extraRows note",
  earnings: "partnerId lockerId month complete dataUntil parcels lockerRevenueCents partnerRevenueCents shareBps",
  payouts: "id revision partnerId periodStart periodEnd kind status amountCents vatCents grossCents vatBps bankRevision maskedIban bankValid paidOn reference partnerInvoiceNo",
  payoutLines: "id payoutId lockerId amountCents sourceRevision",
  audit: "id at actorId action entityId detail",
  settings: "revision enabled catalogEnabled holdDays vatBps requireApproval pendingMaxActive",
  permissions: "canEditProfile canReserve canReadFinancials canAdminister",
};
function project(value: unknown, keys: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Invalid cabinet projection");
  const result: Record<string, unknown> = {};
  for (const key of keys.split(" ")) {
    if (!(key in value)) throw new Error("Missing cabinet field");
    const cell = value[key];
    if (key.endsWith("Cents") && cell !== null && (typeof cell !== "string" || !/^-?\d{1,102}$/.test(cell))) throw new Error("Invalid exact amount");
    if (key.endsWith("Bps") && cell !== null && (!Number.isInteger(cell) || Number(cell) < 0 || Number(cell) > 10000)) throw new Error("Invalid percentage");
    if (key === "revision" && (!Number.isSafeInteger(cell) || Number(cell) < 1)) throw new Error("Invalid revision");
    if (key.endsWith("Id") && key !== "externalId" && cell !== null && (typeof cell !== "string" || !UUID.test(cell))) throw new Error("Invalid entity");
    if (cell !== null && !["string", "number", "boolean"].includes(typeof cell) && !["extraRows", "detail"].includes(key)) throw new Error("Unexpected nested value");
    result[key] = cell;
  }
  return result;
}
export function projectSnapshot(value: unknown, scope: Scope): Snapshot {
  if (!isRecord(value) || value.schemaVersion !== PARTNER_CABINET_VERSION || value.mode !== "database" || value.scope !== scope) throw new Error("Unsupported cabinet schema");
  const permissions = project(value.permissions, fields.permissions);
  if (Object.values(permissions).some(cell => typeof cell !== "boolean") || permissions.canAdminister !== (scope === "admin")) throw new Error("Invalid permissions");
  const result: Record<string, unknown> = {
    schemaVersion: PARTNER_CABINET_VERSION, mode: "database", scope, permissions,
    profile: value.profile === null ? null : project(value.profile, fields.profile),
    settings: value.settings === null ? null : project(value.settings, fields.settings),
  };
  for (const name of ["lockers", "extras", "shares", "reservations", "payments", "months", "earnings", "payouts", "payoutLines", "audit"] as const) {
    const rows = value[name];
    if (!Array.isArray(rows) || rows.length > 200) throw new Error("Invalid cabinet rows");
    result[name] = rows.map(row => project(row, fields[name]));
  }
  if (!Array.isArray(value.profiles) || value.profiles.length > 200) throw new Error("Invalid profile rows");
  result.profiles = scope === "admin" ? value.profiles.map(row => project(row, fields.profile)) : [];
  if (!isRecord(value.limits) || value.limits.maxRows !== 200 || typeof value.limits.truncated !== "boolean") throw new Error("Invalid row limit");
  result.limits = { maxRows: 200, truncated: value.limits.truncated };
  const snapshot = result as Snapshot;
  snapshot.months = snapshot.months.map(row => {
    if (!Array.isArray(row.extraRows) || row.extraRows.length > 20) throw new Error("Invalid monthly source");
    return { ...row, extraRows: row.extraRows.map(extra => project(extra, "extraId rented priceCents")) } as typeof row;
  });
  snapshot.audit = snapshot.audit.map(row => {
    if (!isRecord(row.detail)) throw new Error("Invalid audit");
    return row;
  });
  const rawLockers = value.lockers as Record<string, unknown>[];
  const today = new Date().toISOString().slice(0, 10);
  snapshot.lockers = snapshot.lockers.map((locker, index) => {
    const raw = rawLockers[index];
    if (scope === "admin") for (const key of ["planDailyParcels", "maxDailyParcels", "averageParcelCents", "planPallets", "planOtherCents"]) {
      if (key in raw) Object.assign(locker, project(raw, key));
    }
    if (permissions.canReadFinancials && (scope === "admin" || snapshot.shares.some(share => share.partnerId === snapshot.profile?.id && share.lockerId === locker.id && share.endOn >= today)) && "maxMonthlyCents" in raw) {
      Object.assign(locker, project(raw, "maxMonthlyCents"));
    }
    return locker;
  });
  if (scope === "partner") {
    const id = snapshot.profile?.id;
    snapshot.audit = []; snapshot.extras = []; snapshot.months = [];
    snapshot.reservations = snapshot.reservations.filter(row => row.partnerId === id);
    snapshot.shares = permissions.canReadFinancials ? snapshot.shares.filter(row => row.partnerId === id) : [];
    snapshot.earnings = permissions.canReadFinancials ? snapshot.earnings.filter(row => row.partnerId === id) : [];
    snapshot.payouts = permissions.canReadFinancials ? snapshot.payouts.filter(row => row.partnerId === id) : [];
    snapshot.payoutLines = snapshot.payoutLines.filter(row => snapshot.payouts.some(payout => payout.id === row.payoutId));
    snapshot.payments = permissions.canReadFinancials ? snapshot.payments.filter(row => snapshot.reservations.some(reservation => reservation.id === row.reservationId)) : [];
  }
  return snapshot;
}
