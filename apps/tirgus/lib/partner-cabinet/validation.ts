import { ADMIN_ACTIONS, ADMIN_VIEWS, PARTNER_ACTIONS, PARTNER_VIEWS, type CabinetAction, type Command, type Scope } from "./contract";
import { COMMAND_FIELDS, type FieldDefinition } from "./commands";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export class CabinetError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const invalid = (message = "Pārbaudi ievadītos laukus un to formātu."): never => { throw new CabinetError(400, "INVALID_INPUT", message); };
export function validCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(19|20)\d{2}-\d{2}-\d{2}$|^2100-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
function validateField(field: FieldDefinition, value: unknown, action: CabinetAction): void {
  if (value === undefined) { if (field.required) invalid(`Aizpildi lauku: ${field.label}.`); return; }
  if (field.type === "date" && (value === null || value === "") && !field.required) return;
  switch (field.type) {
    case "boolean": if (typeof value !== "boolean" || field.key === "consent" && value !== true) invalid(); break;
    case "uuid": if (typeof value !== "string" || !UUID.test(value)) invalid(); break;
    case "date": if (!validCalendarDate(value)) invalid("Norādi derīgu kalendāra datumu."); break;
    case "int":
      if (!Number.isSafeInteger(value) || Number(value) < (field.min ?? 0) || Number(value) > (field.max ?? 2_000_000_000)) invalid();
      break;
    case "money":
      if (typeof value !== "string" || !/^-?\d{1,16}$/.test(value) || BigInt(value) > BigInt("9000000000000000") || BigInt(value) < -BigInt("9000000000000000")
        || BigInt(value) < BigInt(0) && !(action === "reservation.payment" || field.key === "otherRevenueCents")) invalid("Summas jānorāda precīzās centu virknēs.");
      break;
    case "extras":
    case "monthExtras": {
      if (!Array.isArray(value) || value.length > 20) invalid();
      const monthly = field.type === "monthExtras";
      for (const row of value as unknown[]) {
        if (!isRecord(row)) invalid();
        const fields: FieldDefinition[] = monthly
          ? [{ key: "extraId", type: "uuid", label: "Vieta", required: true }, { key: "rented", type: "int", label: "Skaits", required: true, max: 10000 }, { key: "priceCents", type: "money", label: "Cena", required: true }]
          : [{ key: "id", type: "uuid", label: "ID" }, { key: "kind", type: "text", label: "Nosaukums", required: true, max: 100 }, { key: "places", type: "int", label: "Skaits", required: true, max: 10000 }, { key: "priceCents", type: "money", label: "Cena", required: true }, { key: "active", type: "boolean", label: "Aktīvs" }];
        if (Object.keys(row as Record<string, unknown>).some(key => !fields.some(item => item.key === key))) invalid();
        for (const item of fields) validateField(item, (row as Record<string, unknown>)[item.key], action);
      }
      break;
    }
    default:
      if (typeof value !== "string" || value.trim().length < (field.required ? field.min ?? 1 : field.min ?? 0)
        || value.length > (field.max ?? 2000) || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)
        || !["note", "description", "reason"].includes(field.key) && /[\r\n\t]/.test(value)) invalid();
  }
}
export function validateCommand(value: unknown, scope: Scope): Command {
  if (!isRecord(value) || Object.keys(value).some(key => !["action", "requestId", "expectedRevision", "payload"].includes(key))) invalid();
  const body = value as Record<string, unknown>;
  const allowed: readonly string[] = scope === "admin" ? ADMIN_ACTIONS : PARTNER_ACTIONS;
  if (typeof body.action !== "string" || !allowed.includes(body.action) || typeof body.requestId !== "string" || !UUID.test(body.requestId)
    || !Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < 0 || Number(body.expectedRevision) > 2_000_000_000 || !isRecord(body.payload)) invalid();
  const action = body.action as CabinetAction;
  const payload = body.payload as Record<string, unknown>;
  const fields = COMMAND_FIELDS[action];
  if (Object.keys(payload).some(key => !fields.some(field => field.key === key))) invalid("Pieprasījumā ir neatļauti lauki.");
  for (const field of fields) validateField(field, payload[field.key], action);
  if (action === "profile.save" && payload.source !== undefined && payload.source !== "tirgus" && payload.source !== "") invalid();
  return { action, requestId: body.requestId as string, expectedRevision: body.expectedRevision as number, payload };
}
export function cabinetQuery(url: URL, scope: Scope) {
  const result: Record<string, string> = {};
  for (const key of ["view", "month", "year", "half", "entityId", "search"]) {
    const values = url.searchParams.getAll(key);
    if (values.length > 1) invalid();
    const value = values[0];
    if (value === undefined || value === "") continue;
    if (value.length > 120) invalid();
    result[key] = value;
  }
  const views = scope === "admin" ? ADMIN_VIEWS : PARTNER_VIEWS;
  if (result.view && !views.some(row => row.view === result.view)) invalid();
  if (result.month && !validCalendarDate(`${result.month}-01`) || result.year && !/^(20[2-9]\d|2100)$/.test(result.year)
    || result.half && !["1", "2"].includes(result.half) || result.half && !result.year || result.entityId && !UUID.test(result.entityId)
    || result.search && /[\u0000-\u001f\u007f]/.test(result.search)) invalid();
  return result;
}
