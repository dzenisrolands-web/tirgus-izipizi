import type { CabinetAction } from "./contract";

export type FieldType = "text" | "money" | "int" | "boolean" | "date" | "uuid" | "extras" | "monthExtras";
export type FieldDefinition = { key: string; label: string; type: FieldType; required?: boolean; max?: number; min?: number };
const field = (key: string, label: string, type: FieldType = "text", extra: Partial<FieldDefinition> = {}): FieldDefinition => ({ key, label, type, ...extra });
const id = field("id", "Ieraksts", "uuid", { required: true });
const reason = field("reason", "Pamatojums", "text", { required: true, min: 3, max: 1000 });
const date = (key: string, label: string, required = true) => field(key, label, "date", { required });
export const COMMAND_FIELDS: Record<CabinetAction, readonly FieldDefinition[]> = {
  "profile.save": [
    field("fullName", "Kontaktpersona", "text", { required: true, max: 120 }),
    field("phone", "Tālrunis", "text", { required: true, max: 40 }), field("city", "Pilsēta", "text", { required: true, max: 120 }),
    field("partnerType", "person vai company", "text", { required: true, max: 10 }),
    field("companyName", "Uzņēmuma nosaukums", "text", { max: 200 }), field("companyRegNo", "Reģistrācijas numurs", "text", { max: 40 }),
    field("address", "Adrese", "text", { max: 300 }), field("vatPayer", "PVN maksātājs", "boolean"),
    field("vatNo", "PVN numurs", "text", { max: 40 }), field("iban", "IBAN", "text", { max: 34 }),
    field("consent", "Piekrītu datu apstrādei", "boolean", { required: true }),
    field("source", "Avots", "text", { max: 10 }),
  ],
  "reservation.create": [field("lockerId", "Pakomāts", "uuid", { required: true }), field("shareBps", "Daļa bāzes punktos", "int", { required: true, min: 1, max: 10000 }), field("note", "Ziņa", "text", { max: 1000 })],
  "reservation.cancel": [id],
  "settings.save": [field("enabled", "Kabinets aktivizēts", "boolean"), field("catalogEnabled", "Publicēt pārdošanas katalogu", "boolean"), field("holdDays", "Rezervācijas dienas", "int", { min: 1, max: 90 }), field("vatBps", "PVN bāzes punktos", "int", { min: 0, max: 10000 }), field("requireApproval", "Rezervācijai vajag apstiprinājumu", "boolean"), field("pendingMaxActive", "Pending profils: turējumu limits", "int", { min: 0, max: 20 }), reason],
  "partner.add": [field("email", "E-pasts", "text", { required: true, max: 254 }), field("fullName", "Kontaktpersona", "text", { required: true, max: 120 }), field("phone", "Tālrunis", "text", { max: 40 }), field("partnerType", "person vai company", "text", { required: true, max: 10 }), field("companyName", "Uzņēmums", "text", { max: 200 }), field("companyRegNo", "Reģistrācijas numurs", "text", { max: 40 }), reason],
  "partner.review": [
    id, field("email", "E-pasts (labojams tikai nesasaistītam profilam)", "text", { max: 254 }),
    field("fullName", "Kontaktpersona", "text", { max: 120 }), field("phone", "Tālrunis", "text", { max: 40 }),
    field("city", "Pilsēta", "text", { max: 120 }), field("partnerType", "Partnera veids", "text", { max: 10 }),
    field("companyName", "Uzņēmuma nosaukums", "text", { max: 200 }), field("companyRegNo", "Reģistrācijas numurs", "text", { max: 40 }),
    field("address", "Juridiskā adrese", "text", { max: 300 }), field("vatPayer", "PVN maksātājs", "boolean"),
    field("vatNo", "PVN numurs", "text", { max: 40 }), field("iban", "IBAN bez atstarpēm (tukšs — saglabāt esošo)", "text", { max: 34 }),
    field("status", "pending/approved/rejected/suspended", "text", { required: true, max: 20 }),
    field("idVerified", "Identitāte pārbaudīta", "boolean"), field("idMethod", "Pārbaudes veids", "text", { max: 200 }),
    date("ndaSignedOn", "NDA datums", false), reason,
  ],
  "partner.bank.verify": [id, field("bankRevision", "Bankas datu versija", "int", { required: true, min: 1 }), reason],
  "locker.save": [
    field("id", "Pakomāta ID", "uuid"), field("name", "Nosaukums", "text", { required: true, max: 200 }), field("city", "Pilsēta", "text", { max: 120 }), field("address", "Adrese", "text", { max: 300 }),
    field("externalId", "Saite ar esošo pakomātu (pārskatīts ID)", "text", { max: 100 }), field("description", "Apraksts", "text", { max: 2000 }),
    field("status", "planned/operating/closed", "text", { required: true, max: 20 }), field("active", "Aktīvs", "boolean"), field("forSale", "Daļas pārdošanā", "boolean"),
    field("openingBalanceVerified", "Sākuma atlikums pārbaudīts", "boolean"), field("shareTotalBps", "Partneriem bāzes punkti", "int", { required: true, min: 1, max: 10000 }),
    field("pricePerPercentCents", "Cena centos par 1 %", "money", { required: true }), field("minShareBps", "Minimālā daļa bāzes punktos", "int", { required: true, min: 1, max: 10000 }),
    field("compartments", "Nodalījumi", "int", { min: 0, max: 10000 }), field("palletPlaces", "Palešu vietas", "int", { min: 0, max: 10000 }), field("palletPriceCents", "Paletes cena centos", "money"),
    field("planDailyParcels", "Plānotie sūtījumi dienā", "int", { min: 0, max: 100000 }), field("maxDailyParcels", "Maksimālie sūtījumi dienā", "int", { min: 0, max: 100000 }),
    field("averageParcelCents", "Vidējie neto ieņēmumi centos par sūtījumu", "money"), field("planPallets", "Plānotās izīrētās paletes", "int", { min: 0, max: 10000 }), field("planOtherCents", "Plānotie citi ieņēmumi centos", "money"),
    field("photoPath", "Augšupielādētais attēls", "text", { max: 100 }), field("extras", "Papildu vietas", "extras"), reason,
  ],
  "share.add": [field("partnerId", "Partneris", "uuid", { required: true }), field("lockerId", "Pakomāts", "uuid", { required: true }), field("shareBps", "Bāzes punkti", "int", { required: true, min: 1, max: 10000 }), field("investmentCents", "Ieguldījums centos bez PVN", "money", { required: true }), date("startOn", "Līguma sākums"), date("endOn", "Līguma beigas"), field("contractNo", "Līguma numurs", "text", { required: true, max: 100 }), reason],
  "share.end": [id, date("endOn", "Līguma pēdējā diena"), reason],
  "monthly.save": [
    field("lockerId", "Pakomāts", "uuid", { required: true }), field("month", "Mēnesis YYYY-MM", "text", { required: true, max: 7 }),
    field("complete", "Pilns mēnesis", "boolean"), date("dataUntil", "Dati līdz"),
    field("parcels", "Sūtījumu skaits", "int", { required: true, min: 0, max: 10000000 }),
    field("parcelRevenueCents", "Sūtījumu neto ieņēmumi centos", "money", { required: true }),
    field("palletsRented", "Izīrētās paletes", "int", { required: true, min: 0, max: 10000 }), field("palletPriceCents", "Paletes cena centos šajā mēnesī", "money", { required: true }),
    field("otherRevenueCents", "Citi neto ieņēmumi centos", "money", { required: true }), field("extraRows", "Papildu vietu mēneša dati", "monthExtras", { required: true }),
    field("note", "Piezīme", "text", { max: 1000 }), reason,
  ],
  "reservation.contract": [id, field("contractNo", "Līguma numurs", "text", { required: true, max: 100 }), date("contractOn", "Līguma datums"), date("startOn", "Sākuma datums"), date("endOn", "Beigu datums"), reason],
  "reservation.invoice": [id, field("invoiceNo", "Ārējā rēķina numurs", "text", { required: true, max: 100 }), date("invoiceOn", "Rēķina datums"), date("dueOn", "Apmaksāt līdz"), reason],
  "reservation.payment": [id, field("amountCents", "Saņemts centos ar PVN (mīnuss — pirms pilnas apmaksas korekcija)", "money", { required: true }), date("paidOn", "Bankas maksājuma datums"), field("reference", "Bankas atsauce", "text", { required: true, max: 200 }), reason],
  "reservation.extend": [id, field("days", "Pagarinājums dienās", "int", { required: true, min: 1, max: 90 }), reason],
  "reservation.cancel.admin": [id, reason],
  "payout.generate": [field("year", "Gads", "int", { required: true, min: 2020, max: 2100 }), field("half", "Pusgads", "int", { required: true, min: 1, max: 2 }), reason],
  "payout.approve": [id, reason],
  "payout.paid": [id, date("paidOn", "Pārskaitījuma datums"), field("reference", "Bankas atsauce", "text", { required: true, max: 200 }), field("partnerInvoiceNo", "Partnera rēķins / dokumenta atsauce", "text", { max: 100 }), reason],
};
