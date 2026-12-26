/** Server-only module. Never import from a client component. */
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { assertSuperAdmin } from "./admin-auth";
import {
  FRANCHISE_CONSENT_VERSION, FRANCHISE_SCHEMA_VERSION, FRANCHISE_INTERESTS,
  type FranchiseApplication, type FranchiseState, type FranchiseAdminApplication,
} from "./franchise-contract";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const privateHeaders = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Cookie",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
export class FranchiseError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function franchiseJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: {
    ...privateHeaders, ...(status === 429 ? { "Retry-After": "60" } : {}),
  } });
}
export function franchiseFailure(error: unknown) {
  return error instanceof FranchiseError
    ? franchiseJson({ ok: false, code: error.code, error: error.message }, error.status)
    : franchiseJson({ ok: false, code: "UNAVAILABLE", error: "Partneru pieteikumu pakalpojums pašlaik nav pieejams. Mēģini vēlāk." }, 503);
}
export function franchiseService(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export async function franchiseRpc(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await client.rpc(name, args);
  if (error) {
    if (error.code === "P2001") throw new FranchiseError(400, "INVALID_INPUT", "Pārbaudi ievadīto informāciju.");
    if (error.code === "P2002" || error.code === "23505") throw new FranchiseError(409, "CONFLICT", "Informācija ir mainījusies. Atjauno datus pirms atkārtota iesnieguma.");
    if (error.code === "P2003") throw new FranchiseError(429, "RATE_LIMITED", "Pirms atkārtota iesnieguma nogaidi vismaz minūti.");
    if (error.code === "P2004") throw new FranchiseError(404, "NOT_FOUND", "Pieteikums nav atrasts.");
    throw new FranchiseError(503, "UNAVAILABLE", "Partneru pieteikumu pakalpojums pašlaik nav pieejams. Mēģini vēlāk.");
  }
  return data;
}
export async function assertFranchiseReady(client: SupabaseClient): Promise<void> {
  if (process.env.FRANCHISE_ENTRY_ENABLED === "false") throw new FranchiseError(503, "UNAVAILABLE", "Partneru pieteikumu pieņemšana pašlaik ir apturēta.");
  const value = await franchiseRpc(client, "marketplace_partner_ready");
  if (!record(value) || value.ready !== true || value.version !== FRANCHISE_SCHEMA_VERSION) {
    throw new FranchiseError(503, "UNAVAILABLE", "Partneru pieteikumu pieņemšana vēl nav aktivizēta.");
  }
}
export async function franchiseIdentity(req: Request, admin = false): Promise<{ client: SupabaseClient; user: User }> {
  if (admin) {
    const result = await assertSuperAdmin(req);
    if ("error" in result) throw new FranchiseError(result.status, "UNAUTHORIZED", result.status === 401 ? "Lūdzu pieslēdzies." : "Nav piekļuves šai darbībai.");
    return { client: result.supabase, user: result.user };
  }
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new FranchiseError(401, "UNAUTHORIZED", "Lūdzu pieslēdzies.");
  const client = franchiseService();
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user || !uuid.test(data.user.id)) throw new FranchiseError(401, "UNAUTHORIZED", "Lūdzu pieslēdzies vēlreiz.");
  if (!data.user.email_confirmed_at || !data.user.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.user.email)) {
    throw new FranchiseError(403, "EMAIL_UNVERIFIED", "Pirms partnera pieteikuma apstiprini savu e-pastu.");
  }
  return { client, user: data.user };
}
export async function franchiseBody(req: Request): Promise<Record<string, unknown>> {
  const contentType = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new FranchiseError(415, "INVALID_INPUT", "Nepieciešams JSON pieprasījums.");
  if (Number(req.headers.get("content-length")) > 16_384) throw new FranchiseError(413, "INVALID_INPUT", "Pieprasījums ir pārāk liels.");
  const reader = req.body?.getReader();
  if (!reader) throw new FranchiseError(400, "INVALID_INPUT", "Trūkst pieteikuma informācijas.");
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16_384) { await reader.cancel(); throw new FranchiseError(413, "INVALID_INPUT", "Pieprasījums ir pārāk liels."); }
      chunks.push(value);
    }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    if (!record(value)) throw new Error("Invalid body");
    return value;
  } catch (error) {
    if (error instanceof FranchiseError) throw error;
    throw new FranchiseError(400, "INVALID_INPUT", "Nederīga pieteikuma informācija.");
  } finally { reader.releaseLock(); }
}
function text(body: Record<string, unknown>, key: string, min: number, max: number, multiline = false): string {
  const raw = body[key] === undefined && min === 0 ? "" : body[key];
  if (typeof raw !== "string") throw new FranchiseError(400, "INVALID_INPUT", "Pārbaudi pieteikuma laukus.");
  const value = raw.replace(/\r\n/g, "\n").trim();
  if (value.length < min || value.length > max || [...value].some(char =>
    /[\u0000-\u001f\u007f]/.test(char) && !(multiline && char === "\n"))) {
    throw new FranchiseError(400, "INVALID_INPUT", "Pārbaudi pieteikuma laukus un to garumu.");
  }
  return value;
}
function requestId(body: Record<string, unknown>): string {
  if (typeof body.requestId !== "string" || !uuid.test(body.requestId)) throw new FranchiseError(400, "INVALID_INPUT", "Nederīgs pieprasījuma identifikators.");
  return body.requestId;
}
function revision(body: Record<string, unknown>, min: number): number {
  if (!Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < min || Number(body.expectedRevision) > 2_000_000_000) {
    throw new FranchiseError(400, "INVALID_INPUT", "Atjauno pieteikuma datus.");
  }
  return body.expectedRevision as number;
}
function onlyFields(body: Record<string, unknown>, fields: string[]) {
  if (Object.keys(body).some(key => !fields.includes(key))) throw new FranchiseError(400, "INVALID_INPUT", "Neparedzēti pieteikuma lauki.");
}
export function franchiseSubmission(body: Record<string, unknown>) {
  onlyFields(body, ["contactName","phone","city","interest","company","message","consent","requestId","expectedRevision","source","website"]);
  if (body.source !== undefined && body.source !== null && body.source !== "tirgus"
    || body.website !== undefined && body.website !== "") throw new FranchiseError(400, "INVALID_INPUT", "Pārbaudi pieteikuma laukus.");
  if (body.consent !== true || !FRANCHISE_INTERESTS.some(item => item.value === body.interest)) throw new FranchiseError(400, "INVALID_INPUT", "Izvēlies sadarbības virzienu un apstiprini piekrišanu.");
  const phone = text(body, "phone", 6, 40);
  if (!/^\+?[\d ()-]+$/.test(phone) || phone.replace(/\D/g, "").length < 6) throw new FranchiseError(400, "INVALID_INPUT", "Pārbaudi tālruņa numuru.");
  return { requestId: requestId(body), revision: revision(body, 0), payload: {
    contactName: text(body, "contactName", 1, 120), phone, city: text(body, "city", 1, 120),
    interest: body.interest, company: text(body, "company", 0, 200), message: text(body, "message", 0, 2000, true),
    consentVersion: FRANCHISE_CONSENT_VERSION,
    ...(body.source !== undefined ? { source: body.source } : {}),
  } };
}
export function franchiseDecision(body: Record<string, unknown>) {
  onlyFields(body, ["applicationId","action","reason","requestId","expectedRevision"]);
  if (typeof body.applicationId !== "string" || !uuid.test(body.applicationId)
    || typeof body.action !== "string" || !["approve","reject","suspend","resume"].includes(body.action)) {
    throw new FranchiseError(400, "INVALID_INPUT", "Nederīgs lēmums.");
  }
  return { applicationId: body.applicationId, action: body.action, reason: text(body, "reason", 3, 1000, true),
    requestId: requestId(body), revision: revision(body, 1) };
}

/** Project again at the HTTP boundary; never spread DB/service-role data. */
export function franchiseApplication(value: unknown): FranchiseApplication {
  if (!record(value) || typeof value.id !== "string" || !uuid.test(value.id)
    || typeof value.status !== "string" || !["pending","approved","rejected"].includes(value.status)
    || !FRANCHISE_INTERESTS.some(item => item.value === value.interest)
    || !Number.isInteger(value.revision) || Number(value.revision) < 1
    || value.consentVersion !== FRANCHISE_CONSENT_VERSION) throw new Error("Invalid franchise projection");
  for (const field of ["contactName","phone","city","company","message","submittedAt","updatedAt"]) {
    if (typeof value[field] !== "string") throw new Error("Invalid franchise projection");
  }
  if (value.decisionReason !== null && typeof value.decisionReason !== "string") throw new Error("Invalid decision reason");
  if (value.source !== null && value.source !== "tirgus") throw new Error("Invalid application source");
  return {
    id: value.id, contactName: value.contactName as string, phone: value.phone as string, city: value.city as string,
    interest: value.interest as FranchiseApplication["interest"], company: value.company as string,
    message: value.message as string, consentVersion: FRANCHISE_CONSENT_VERSION,
    status: value.status as FranchiseApplication["status"], revision: value.revision as number,
    submittedAt: value.submittedAt as string, updatedAt: value.updatedAt as string,
    decisionReason: value.decisionReason as string | null,
    source: value.source,
  };
}
export function franchiseState(value: unknown): FranchiseState {
  if (!record(value) || !("application" in value) || !("membership" in value)) throw new Error("Invalid franchise state");
  let membership: FranchiseState["membership"] = null;
  if (value.membership !== null) {
    if (!record(value.membership) || typeof value.membership.status !== "string" || !["active","suspended"].includes(value.membership.status)
      || typeof value.membership.updatedAt !== "string") throw new Error("Invalid membership");
    membership = { status: value.membership.status as "active" | "suspended", updatedAt: value.membership.updatedAt };
  }
  const application = value.application === null ? null : franchiseApplication(value.application);
  if (membership && application?.status !== "approved" || application?.status === "approved" && !membership) throw new Error("Inconsistent membership");
  return { application, membership };
}
export function franchiseAdminApplication(value: unknown): FranchiseAdminApplication {
  const application = franchiseApplication(value);
  if (!record(value) || typeof value.email !== "string"
    || !(value.membershipStatus === null || typeof value.membershipStatus === "string" && ["active","suspended"].includes(value.membershipStatus))) throw new Error("Invalid queue projection");
  if ((value.membershipStatus !== null) !== (application.status === "approved")) throw new Error("Inconsistent queue");
  return { ...application, email: value.email, membershipStatus: value.membershipStatus as FranchiseAdminApplication["membershipStatus"] };
}
export function franchiseCursor(req: Request): { p_before: string | null; p_before_id: string | null } {
  const cursor = new URL(req.url).searchParams.get("cursor");
  if (!cursor) return { p_before: null, p_before_id: null };
  try {
    if (cursor.length > 300 || !/^[\w-]+$/.test(cursor)) throw new Error("Cursor");
    const data: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!record(data) || typeof data.id !== "string" || !uuid.test(data.id)
      || typeof data.at !== "string" || !Number.isFinite(Date.parse(data.at))) throw new Error("Cursor");
    return { p_before: data.at, p_before_id: data.id };
  } catch { throw new FranchiseError(400, "INVALID_INPUT", "Nederīga nākamās lapas saite."); }
}
