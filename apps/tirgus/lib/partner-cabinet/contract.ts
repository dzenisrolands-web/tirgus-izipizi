export const PARTNER_CABINET_VERSION = "native-partner-cabinet-v1";
export const PARTNER_BASE = "/fransize/kabinets";
export const ADMIN_BASE = "/admin/fransize";
export type Cents = string;
export type BasisPoints = number;
export type Scope = "partner" | "admin";
export type PartnerView = "overview" | "profile" | "catalog" | "reservations" | "payouts" | "application";
export type AdminView = "overview" | "partners" | "lockers" | "reservations" | "registry" | "monthly" | "payouts" | "settings" | "audit" | "applications";

export type Profile = {
  id: string; revision: number; fullName: string; email: string; phone: string; city: string;
  partnerType: "person" | "company"; companyName: string; companyRegNo: string; address: string;
  vatPayer: boolean; vatNo: string; status: "pending" | "approved" | "rejected" | "suspended";
  idVerified: boolean; idMethod: string; ndaSignedOn: string | null;
  iban: string | null; maskedIban: string | null; ibanRedacted: boolean;
  bankRevision: number; bankVerifiedRevision: number | null; bankChangedAt: string | null;
  applicationId: string | null; applicationRevision: number | null;
};
export type LockerExtra = { id: string; lockerId: string; kind: string; places: number; priceCents: Cents; active: boolean };
export type Locker = {
  id: string; revision: number; name: string; city: string; address: string; description: string;
  externalId: string; status: "planned" | "operating" | "closed"; active: boolean; forSale: boolean;
  openingBalanceVerified: boolean | null; shareTotalBps: BasisPoints | null; availableBps: BasisPoints | null;
  pricePerPercentCents: Cents | null; minShareBps: BasisPoints | null; palletPlaces: number | null; palletPriceCents: Cents | null;
  compartments: number | null; photoPath: string | null;
  planDailyParcels?: number | null; maxDailyParcels?: number | null; averageParcelCents?: Cents | null;
  planPallets?: number | null; planOtherCents?: Cents | null;
  maxMonthlyCents?: Cents | null;
};
export type Share = {
  id: string; revision: number; partnerId: string; lockerId: string; shareBps: BasisPoints;
  investmentCents: Cents; startOn: string; endOn: string; contractNo: string;
  status: "active" | "ended"; reservationId: string | null;
};
export type Reservation = {
  id: string; revision: number; number: string; partnerId: string; lockerId: string;
  shareBps: BasisPoints; pricePerPercentCents: Cents; netCents: Cents; vatBps: BasisPoints;
  vatCents: Cents; grossCents: Cents; receivedCents: Cents;
  status: "reserved" | "contract" | "invoiced" | "paid" | "cancelled" | "expired";
  expiresAt: string | null; contractNo: string; contractOn: string | null;
  startOn: string | null; endOn: string | null;
  invoiceNo: string; invoiceOn: string | null; dueOn: string | null; paidOn: string | null;
  shareId: string | null; note: string; cancelReason: string;
};
export type Payment = { id: string; reservationId: string; amountCents: Cents; paidOn: string; reference: string; createdAt: string };
export type MonthExtra = { extraId: string; rented: number; priceCents: Cents };
export type Monthly = {
  id: string; revision: number; lockerId: string; month: string; complete: boolean; dataUntil: string;
  parcels: number; parcelRevenueCents: Cents; palletsRented: number; palletPriceCents: Cents;
  storageRevenueCents: Cents; extrasRevenueCents: Cents; otherRevenueCents: Cents; totalRevenueCents: Cents;
  extraRows: MonthExtra[]; note: string;
};
export type Earning = {
  partnerId: string; lockerId: string; month: string; complete: boolean; dataUntil: string;
  parcels: number; lockerRevenueCents: Cents; partnerRevenueCents: Cents; shareBps: BasisPoints;
};
export type Payout = {
  id: string; revision: number; partnerId: string; periodStart: string; periodEnd: string;
  kind: "regular" | "adjustment"; status: "draft" | "approved" | "paid";
  amountCents: Cents; vatCents: Cents; grossCents: Cents; vatBps: BasisPoints;
  bankRevision: number | null; maskedIban: string | null; bankValid: boolean;
  paidOn: string | null; reference: string; partnerInvoiceNo: string;
};
export type PayoutLine = { id: string; payoutId: string; lockerId: string; amountCents: Cents; sourceRevision: string };
export type Settings = {
  revision: number; enabled: boolean; catalogEnabled: boolean; holdDays: number;
  vatBps: BasisPoints; requireApproval: boolean; pendingMaxActive: number;
};
export type AuditEvent = { id: string; at: string; actorId: string; action: string; entityId: string | null; detail: Record<string, unknown> };
export type PermissionSet = { canEditProfile: boolean; canReserve: boolean; canReadFinancials: boolean; canAdminister: boolean };
export type Snapshot = {
  schemaVersion: typeof PARTNER_CABINET_VERSION; mode: "database"; scope: Scope;
  profile: Profile | null; permissions: PermissionSet; settings: Settings | null;
  profiles: Profile[]; lockers: Locker[]; extras: LockerExtra[]; shares: Share[];
  reservations: Reservation[]; payments: Payment[]; months: Monthly[]; earnings: Earning[];
  payouts: Payout[]; payoutLines: PayoutLine[]; audit: AuditEvent[];
  limits: { maxRows: number; truncated: boolean };
};

export const PARTNER_ACTIONS = ["profile.save", "reservation.create", "reservation.cancel"] as const;
export const ADMIN_ACTIONS = [
  "settings.save", "partner.add", "partner.review", "partner.bank.verify",
  "locker.save", "share.add", "share.end", "monthly.save",
  "reservation.contract", "reservation.invoice", "reservation.payment", "reservation.extend", "reservation.cancel.admin",
  "payout.generate", "payout.approve", "payout.paid",
] as const;
export type CabinetAction = (typeof PARTNER_ACTIONS)[number] | (typeof ADMIN_ACTIONS)[number];
export type CommandDraft = { action: CabinetAction; expectedRevision: number; payload: Record<string, unknown> };
export type Command = CommandDraft & { requestId: string };
export type CommandReceipt = { replayed: boolean; entityId: string | null; action: CabinetAction };
export type CabinetResponse = { ok: true; snapshot: Snapshot; receipt?: CommandReceipt };
export type CabinetFailure = { ok: false; code: string; error: string };
export type ViewQuery = { view?: string; month?: string; year?: string; half?: string; entityId?: string };
export type ExecuteCommand = (draft: CommandDraft) => Promise<CabinetResponse>;
export type UploadImage = (file: File) => Promise<string>;

export const PARTNER_VIEWS: readonly { view: PartnerView; href: string; label: string }[] = [
  { view: "overview", href: PARTNER_BASE, label: "Pārskats" },
  { view: "profile", href: `${PARTNER_BASE}/profils`, label: "Profils" },
  { view: "catalog", href: `${PARTNER_BASE}/dalas`, label: "Daļas" },
  { view: "reservations", href: `${PARTNER_BASE}/rezervacijas`, label: "Rezervācijas" },
  { view: "payouts", href: `${PARTNER_BASE}/izmaksas`, label: "Izmaksas" },
  { view: "application", href: `${PARTNER_BASE}/pieteikums`, label: "Pieteikums" },
];
export const ADMIN_VIEWS: readonly { view: AdminView; href: string; label: string }[] = [
  { view: "overview", href: `${ADMIN_BASE}/uzskaite`, label: "Kopskats" },
  { view: "applications", href: `${ADMIN_BASE}/pieteikumi`, label: "Pieteikumi" },
  { view: "partners", href: `${ADMIN_BASE}/partneri`, label: "Partneri" },
  { view: "lockers", href: `${ADMIN_BASE}/pakomati`, label: "Pakomāti" },
  { view: "reservations", href: `${ADMIN_BASE}/rezervacijas`, label: "Rezervācijas" },
  { view: "registry", href: `${ADMIN_BASE}/registrs`, label: "Daļu reģistrs" },
  { view: "monthly", href: `${ADMIN_BASE}/menesi`, label: "Mēneša dati" },
  { view: "payouts", href: `${ADMIN_BASE}/izmaksas`, label: "Izmaksas" },
  { view: "settings", href: `${ADMIN_BASE}/iestatijumi`, label: "Iestatījumi" },
  { view: "audit", href: `${ADMIN_BASE}/audits`, label: "Audits" },
];
