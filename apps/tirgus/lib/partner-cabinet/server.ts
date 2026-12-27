/** Server-only integration. Intentionally uses ONLY the publishable key + user JWT. */
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { PARTNER_CABINET_VERSION, type Scope, type Snapshot } from "./contract";
import { CabinetError, cabinetQuery, isRecord, UUID, validateCommand } from "./validation";
import { projectSnapshot } from "./projection";
import { cabinetCsv } from "./csv";

export const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  Vary: "Authorization, Cookie",
};
export function cabinetJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { ...PRIVATE_HEADERS, ...(status === 429 ? { "Retry-After": "60" } : {}) } });
}
export function cabinetFailure(error: unknown) {
  return error instanceof CabinetError
    ? cabinetJson({ ok: false, code: error.code, error: error.message }, error.status)
    : cabinetJson({ ok: false, code: "UNAVAILABLE", error: "Partneru finanšu pakalpojums nav pieejams. Darbības izpilde nav apstiprināta." }, 503);
}
function publicClient(token?: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}
export function assertCabinetEnabled() {
  if (process.env.PARTNER_CABINET_ENABLED !== "true") throw new CabinetError(503, "NOT_ACTIVATED", "Finanšu kabinets vēl nav aktivizēts. Esošais sadarbības pieteikums paliek pieejams.");
}
export async function cabinetIdentity(req: Request, scope: Scope): Promise<{ client: SupabaseClient; user: User }> {
  const token = /^Bearer ([^\s]{1,8192})$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new CabinetError(401, "UNAUTHORIZED", "Pieslēdzies, lai turpinātu.");
  const client = publicClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user || !UUID.test(data.user.id)) throw new CabinetError(401, "UNAUTHORIZED", "Sesija beigusies. Pieslēdzies vēlreiz.");
  if (!data.user.email_confirmed_at || !data.user.email) throw new CabinetError(403, "EMAIL_UNVERIFIED", "Vispirms apstiprini savu e-pasta adresi.");
  if (scope === "admin" && data.user.app_metadata?.is_super_admin !== true) throw new CabinetError(403, "FORBIDDEN", "Nav administratora piekļuves.");
  assertCabinetEnabled();
  return { client, user: data.user };
}
export async function cabinetRpc(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await client.rpc(name, args);
  if (error) {
    const map: Record<string, [number, string, string]> = {
      P3001: [400, "INVALID_INPUT", "Pārbaudi laukus, summas, datumus un dokumentu atsauces."],
      P3002: [409, "CONFLICT", "Dati vai pieprasījuma versija mainījusies. Atjauno un pārskati ierakstu pirms atkārtošanas."],
      P3003: [403, "FORBIDDEN", "Darbībai vajag apstiprinātu piekļuvi, identitāti, NDA un vajadzības gadījumā pārbaudītu bankas kontu."],
      P3004: [404, "NOT_FOUND", "Ieraksts nav atrasts vai nav pieejams."],
      P3005: [409, "CAPACITY", "Daļa vairs nav pieejama, pārsniedz atlikumu vai rezervācijas termiņš beidzies. Atjauno datus."],
      P3006: [409, "INCOMPLETE_PERIOD", "Vajadzīgs slēgts periods ar pilniem datiem par visiem līguma mēnešiem un papildu vietām."],
      P3007: [503, "NOT_ACTIVATED", "Finanšu kabinets nav aktivizēts."],
      P3008: [429, "RATE_LIMITED", "Pārāk daudz pieprasījumu. Uzgaidi minūti."],
      P3009: [413, "REPORT_TOO_LARGE", "Sašaurini atskaites periodu vai atlasi pēc vārda, dokumenta numura vai ID."],
      P2001: [400, "INVALID_INPUT", "Pārbaudi pieteikuma informāciju."],
      P2002: [409, "CONFLICT", "Pieteikums mainījies; atjauno datus."],
      "23505": [409, "CONFLICT", "Ieraksts vai dokumenta atsauce jau pastāv."],
      "23514": [400, "INVALID_INPUT", "Ievade neatbilst uzskaites nosacījumiem."],
      "23502": [400, "INVALID_INPUT", "Trūkst obligātas informācijas."],
      "22P02": [400, "INVALID_INPUT", "Nederīgs datu formāts."],
      "22007": [400, "INVALID_INPUT", "Nederīgs datums."],
    };
    const mapped = map[error.code];
    if (mapped) throw new CabinetError(...mapped);
    throw new CabinetError(503, "UNAVAILABLE", "Neizdevās apstiprināt darbību. Atkārtojot nemainītu pieprasījumu, ieraksts netiks dubultots.");
  }
  return data;
}
export async function readBounded(req: Request, maxBytes = 32768): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length")) > maxBytes) throw new CabinetError(413, "TOO_LARGE", "Pieprasījums pārāk liels.");
  const reader = req.body?.getReader();
  if (!reader) throw new CabinetError(400, "INVALID_INPUT", "Trūkst pieprasījuma.");
  try {
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new CabinetError(413, "TOO_LARGE", "Pieprasījums pārāk liels."); }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  } finally { reader.releaseLock(); }
}
async function snapshot(client: SupabaseClient, scope: Scope, query: Record<string, string>): Promise<Snapshot> {
  return projectSnapshot(await cabinetRpc(client, "fr_cabinet_snapshot", { p_scope: scope, p_query: query }), scope);
}
export async function handleCabinet(req: Request, scope: Scope) {
  try {
    const { client } = await cabinetIdentity(req, scope);
    const query = cabinetQuery(new URL(req.url), scope);
    if (req.method === "GET" || req.method === "HEAD") return cabinetJson({ ok: true, snapshot: await snapshot(client, scope, query) });
    if (req.method !== "POST") throw new CabinetError(405, "METHOD_NOT_ALLOWED", "Izmanto GET vai POST pieprasījumu.");
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new CabinetError(415, "INVALID_INPUT", "Nepieciešams JSON pieprasījums.");
    let value: unknown;
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBounded(req))); }
    catch (error) { if (error instanceof CabinetError) throw error; throw new CabinetError(400, "INVALID_INPUT", "Nederīgs pieprasījums."); }
    const command = validateCommand(value, scope);
    const receipt = await cabinetRpc(client, "fr_cabinet_command", {
      p_action: command.action, p_args: command.payload, p_request_id: command.requestId, p_expected_revision: command.expectedRevision,
    });
    if (!isRecord(receipt) || typeof receipt.replayed !== "boolean" || receipt.action !== command.action
      || !(receipt.entityId === null || typeof receipt.entityId === "string" && UUID.test(receipt.entityId))) throw new Error("Invalid command receipt");
    return cabinetJson({ ok: true, receipt: { replayed: receipt.replayed, entityId: receipt.entityId, action: command.action }, snapshot: await snapshot(client, scope, query) });
  } catch (error) { return cabinetFailure(error); }
}
export async function handleReadiness() {
  try {
    assertCabinetEnabled();
    const result = await cabinetRpc(publicClient(), "fr_cabinet_ready");
    if (!isRecord(result) || result.ready !== true || result.version !== PARTNER_CABINET_VERSION) throw new Error("Not ready");
    return cabinetJson({ ready: true, version: PARTNER_CABINET_VERSION, catalogEnabled: result.catalogEnabled === true });
  } catch { return cabinetJson({ ready: false, version: PARTNER_CABINET_VERSION }, 503); }
}
export async function handleCatalog() {
  try {
    assertCabinetEnabled();
    const client = publicClient();
    const readiness = await cabinetRpc(client, "fr_cabinet_ready");
    if (!isRecord(readiness) || readiness.ready !== true || readiness.version !== PARTNER_CABINET_VERSION || readiness.catalogEnabled !== true) {
      throw new CabinetError(503, "NOT_PUBLISHED", "Pārdošanas katalogs vēl nav publicēts; atlikumi nav uzskatāmi par brīviem.");
    }
    const rows = await cabinetRpc(client, "fr_catalog");
    if (!Array.isArray(rows) || rows.length > 1000) throw new Error("Invalid catalog");
    return cabinetJson({ ok: true, catalog: rows.map(row => {
      if (!isRecord(row) || typeof row.id !== "string" || !UUID.test(row.id)
        || ["name", "city", "description", "pricePerPercentCents"].some(key => typeof row[key] !== "string")
        || !/^\d{1,102}$/.test(row.pricePerPercentCents as string)
        || ["shareTotalBps", "availableBps", "minShareBps"].some(key => !Number.isInteger(row[key]) || Number(row[key]) < 0 || Number(row[key]) > 10000)
        || !(row.photoPath === null || typeof row.photoPath === "string" && /^[0-9a-f-]{36}\.webp$/.test(row.photoPath))) throw new Error("Invalid catalog row");
      return { id: row.id, name: row.name, city: row.city, description: row.description, photoPath: row.photoPath,
        shareTotalBps: row.shareTotalBps, availableBps: row.availableBps, minShareBps: row.minShareBps, pricePerPercentCents: row.pricePerPercentCents };
    }) });
  } catch (error) { return cabinetFailure(error); }
}
export async function handleExport(req: Request, scope: Scope) {
  try {
    const { client } = await cabinetIdentity(req, scope);
    const url = new URL(req.url); const report = url.searchParams.get("report") ?? "";
    if (!["partners", "reservations", "registry", "monthly", "payouts"].includes(report)) throw new CabinetError(400, "INVALID_INPUT", "Izvēlies atskaiti.");
    const result = await cabinetRpc(client, "fr_cabinet_export", { p_report: report, p_query: cabinetQuery(url, scope), p_scope: scope });
    return new Response(cabinetCsv(result, report, scope), { headers: { ...PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="izipizi-${report}.csv"`,
    } });
  } catch (error) { return cabinetFailure(error); }
}
