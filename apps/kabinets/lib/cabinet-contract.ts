/** Exact decimal-cent strings at the boundary; never binary floats for ledger amounts. */
export type MoneyCents = string;
/** 100 basis points = 1% of locker net turnover, not 1% of a partner pool. */
export type ShareBps = number;
export type PartnerStatus = "pending" | "approved" | "rejected" | "suspended";
export type ReservationStatus = "reserved" | "contract" | "invoiced" | "paid" | "cancelled" | "expired";
export type PartnerScreen = "overview" | "shares" | "reservations" | "payouts" | "profile" | "join";
export type AdminScreen = "overview" | "lockers" | "locker" | "partners" | "partner" | "reservations" | "reservation" | "registry" | "payouts" | "settings" | "audit";
export type CabinetRole = "partner" | "admin";

export type CabinetProfile = {
  id: string;
  displayName: string;
  email: string;
  partnerType: "person" | "company";
  companyName: string | null;
  phone: string;
  address: string;
  status: PartnerStatus;
  idVerified: boolean;
  ndaSignedOn: string | null;
  bank: { maskedIban: string | null; verification: "unavailable" | "needs-review" | "verified" };
};

export type CabinetLocker = {
  id: string;
  name: string;
  city: string;
  status: "planned" | "operating" | "closed";
  inventory: "unverified" | "verified";
  totalShareBps: ShareBps | null;
  availableShareBps: ShareBps | null;
  pricePerPercentCents: MoneyCents | null;
  palletPlaces: number | null;
};

export type CabinetShare = {
  id: string;
  partnerId: string;
  lockerId: string;
  shareBps: ShareBps;
  investmentCents: MoneyCents;
  startOn: string;
  endOn: string;
  contractNumber: string;
};

export type CabinetReservation = {
  id: string;
  number: string;
  partnerId: string;
  lockerId: string;
  shareBps: ShareBps;
  status: ReservationStatus;
  netCents: MoneyCents;
  vatCents: MoneyCents;
  grossCents: MoneyCents;
  receivedCents: MoneyCents;
  expiresAt: string | null;
  contractNumber: string | null;
  invoiceNumber: string | null;
};

export type CabinetMonth = {
  month: string;
  lockerId: string;
  status: "missing" | "provisional" | "complete";
  netRevenueCents: MoneyCents | null;
  partnerRevenueCents: MoneyCents | null;
  parcels: number | null;
};

export type CabinetPayout = {
  id: string;
  partnerId: string;
  periodStart: string;
  periodEnd: string;
  status: "incomplete" | "draft" | "approved" | "paid";
  amountCents: MoneyCents | null;
  vatCents: MoneyCents | null;
  bankVerified: boolean;
};

export type CabinetAudit = {
  id: string;
  at: string;
  actorLabel: string;
  actionLabel: string;
  objectLabel: string;
};

/** Foundation fixtures are public synthetic examples, NOT an authenticated session. */
export type PartnerFoundationData = {
  mode: "fixture";
  commandsEnabled: false;
  profile: CabinetProfile;
  lockers: readonly CabinetLocker[];
  shares: readonly CabinetShare[];
  reservations: readonly CabinetReservation[];
  months: readonly CabinetMonth[];
  payouts: readonly CabinetPayout[];
};

export type AdminFoundationData = {
  mode: "fixture";
  commandsEnabled: false;
  profiles: readonly CabinetProfile[];
  lockers: readonly CabinetLocker[];
  shares: readonly CabinetShare[];
  reservations: readonly CabinetReservation[];
  months: readonly CabinetMonth[];
  payouts: readonly CabinetPayout[];
  audit: readonly CabinetAudit[];
  settings: { holdDays: number; vatBps: number; pendingMaxActive: number; openingBalancesReconciled: boolean };
};

export type CabinetNavigationItem = { href: string; label: string };
export const PARTNER_NAVIGATION: readonly CabinetNavigationItem[] = [
  { href: "/", label: "Pārskats" }, { href: "/dalas", label: "Daļas" },
  { href: "/rezervacijas", label: "Rezervācijas" }, { href: "/izmaksas", label: "Izmaksas" },
  { href: "/profils", label: "Profils" }, { href: "/pievienoties", label: "Pieteikums" },
];
export const ADMIN_NAVIGATION: readonly CabinetNavigationItem[] = [
  { href: "/admin", label: "Kopskats" }, { href: "/admin/pakomati", label: "Pakomāti" },
  { href: "/admin/partneri", label: "Partneri" }, { href: "/admin/rezervacijas", label: "Rezervācijas" },
  { href: "/admin/registrs", label: "Daļu reģistrs" }, { href: "/admin/izmaksas", label: "Izmaksas" },
  { href: "/admin/iestatijumi", label: "Iestatījumi" }, { href: "/admin/audits", label: "Izmaiņu žurnāls" },
];

export const FOUNDATION_PARTNER_ROUTES: readonly { href: string; screen: PartnerScreen; title: string }[] = [
  { href: "/", screen: "overview", title: "Partnera pārskats" },
  { href: "/dalas", screen: "shares", title: "Daļu piedāvājumi" },
  { href: "/rezervacijas", screen: "reservations", title: "Manas rezervācijas" },
  { href: "/izmaksas", screen: "payouts", title: "Manas izmaksas" },
  { href: "/profils", screen: "profile", title: "Partnera profils" },
  { href: "/pievienoties", screen: "join", title: "Pieteikšanās partnerībai" },
];
export const FOUNDATION_ADMIN_ROUTES: readonly { href: string; screen: AdminScreen; title: string }[] = [
  { href: "/admin", screen: "overview", title: "Admina kopskats" },
  { href: "/admin/pakomati", screen: "lockers", title: "Pakomāti" },
  { href: "/admin/partneri", screen: "partners", title: "Partneri" },
  { href: "/admin/rezervacijas", screen: "reservations", title: "Rezervācijas un darījumi" },
  { href: "/admin/registrs", screen: "registry", title: "Vienotais daļu reģistrs" },
  { href: "/admin/izmaksas", screen: "payouts", title: "Pusgada izmaksas" },
  { href: "/admin/iestatijumi", screen: "settings", title: "Kabineta iestatījumi" },
  { href: "/admin/audits", screen: "audit", title: "Izmaiņu žurnāls" },
];
