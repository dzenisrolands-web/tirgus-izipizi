"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import {
  ADMIN_VIEWS, PARTNER_VIEWS, type AdminView, type CabinetResponse, type Command, type CommandDraft,
  type PartnerView, type Scope, type Snapshot,
} from "@/lib/partner-cabinet/contract";
import { supabase } from "@/lib/supabase";
import { withFranchiseSource } from "@/lib/franchise-attribution";
import { FranchiseCabinet } from "../cabinet";
import { FranchiseAdmin } from "../admin";
import { LoginNotice, Notice, PrivateLoading, secondaryClass, useFranchiseSession, useFranchiseSource } from "../shared";
import { PartnerViews, ScenarioPanel } from "./partner";
import { AdminViews } from "./admin";

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
async function request(url: string, token: string, body?: Command, signal?: AbortSignal): Promise<CabinetResponse> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) throw new HttpError(response.status, typeof data?.error === "string" ? data.error : "Pakalpojums nav pieejams. Darbības saglabāšana nav apstiprināta.");
  return data as CabinetResponse;
}
function photoUrl(path: string | null) {
  if (!path || !/^[0-9a-f-]{36}\.webp$/.test(path)) return null;
  const root = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return root ? `${root.replace(/\/$/, "")}/storage/v1/object/public/fr-lockers/${path}` : null;
}
function Navigation({ scope, view }: { scope: Scope; view: string }) {
  const source = useFranchiseSource();
  const items = scope === "admin" ? ADMIN_VIEWS : PARTNER_VIEWS;
  return <nav aria-label={scope === "admin" ? "Franšīzes administrēšana" : "Partnera kabinets"} className="mb-6 flex flex-wrap gap-2 border-b border-gray-200 pb-4">
    {items.map(item => <Link key={item.view} href={withFranchiseSource(item.href, source)} aria-current={view === item.view ? "page" : undefined}
      className={`rounded-xl px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 ${view === item.view ? "bg-[#192635] text-white" : "bg-white text-gray-700 hover:bg-gray-100"}`}>{item.label}</Link>)}
  </nav>;
}
export function NativePortal({ scope, view, entityId }: { scope: Scope; view: PartnerView | AdminView; entityId?: string }) {
  const { session, authError } = useFranchiseSession();
  if (session === undefined) return <PrivateLoading />;
  if (!session) return <div className="mx-auto max-w-5xl space-y-5 px-4 py-10"><Link href="/fransize" className="text-sm font-semibold underline">← IziPizi franšīze</Link><h1 className="text-2xl font-extrabold">Partnera kabinets</h1>{authError && <Notice error>Sesiju neizdevās pārbaudīt.</Notice>}<LoginNotice /></div>;
  return <PortalSession key={`${session.user.id}:${scope}:${view}:${entityId ?? ""}`} scope={scope} view={view} entityId={entityId} session={session} />;
}
function PortalSession({ scope, view, entityId, session }: { scope: Scope; view: PartnerView | AdminView; entityId?: string; session: Session }) {
  const source = useFranchiseSource();
  const params = useSearchParams();
  const selectedEntity = entityId ?? params?.get("entityId") ?? undefined;
  const query = new URLSearchParams({ view, ...(selectedEntity ? { entityId: selectedEntity } : {}) });
  for (const key of ["month", "year", "half", "search"]) {
    const value = params?.get(key);
    if (value) query.set(key, value);
  }
  const queryString = query.toString();
  const endpoint = scope === "admin" ? "/api/admin/fransize/cabinet" : "/api/fransize/cabinet";
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const retry = useRef<{ fingerprint: string; command: Command } | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const legacy = view === "application" || view === "applications";
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (legacy) return;
    const controller = new AbortController();
    request(`${endpoint}?${queryString}`, session.access_token, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setSnapshot(result.snapshot); setError(""); setStatus(null); } })
      .catch(failure => { if (!controller.signal.aborted) { setSnapshot(null); setStatus(failure instanceof HttpError ? failure.status : 503); setError(failure instanceof Error ? failure.message : "Neizdevās ielādēt datus."); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, queryString, session.access_token, refresh, legacy]);
  const execute = useCallback(async (draft: CommandDraft) => {
    if (busy.current) throw new Error("Iepriekšējā darbība vēl tiek apstrādāta.");
    const fingerprint = JSON.stringify(draft);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, command: { ...draft, requestId: crypto.randomUUID() } };
    busy.current = true;
    setMutating(true);
    setNotice("");
    try {
      const result = await request(`${endpoint}?${queryString}`, session.access_token, retry.current.command);
      retry.current = null;
      if (mounted.current) { setSnapshot(result.snapshot); setError(""); setStatus(null); setNotice(result.receipt?.replayed ? "Iepriekš saglabātais pieprasījums apstiprināts; dubults ieraksts nav izveidots." : "Darbība saglabāta serverī. Zemāk ir aktuālā datu versija."); }
      return result;
    } catch (failure) {
      // Keep the same key after an unknown network outcome. A 409 requires an
      // explicit refresh; never silently retry stale form values at a new revision.
      throw failure instanceof Error ? failure : new Error("Saglabāšana nav apstiprināta. Atkārto nemainīto pieprasījumu vai atjauno datus.");
    } finally { busy.current = false; if (mounted.current) setMutating(false); }
  }, [endpoint, queryString, session.access_token]);
  async function onExport(report: string) {
    const response = await fetch(`${endpoint}/export?${queryString}&report=${encodeURIComponent(report)}`, { cache: "no-store", headers: { Authorization: `Bearer ${session.access_token}` } });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv")) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || "Atskaiti neizdevās sagatavot.");
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `izipizi-${report}.csv`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function onUpload(file: File) {
    const form = new FormData(); form.set("file", file);
    const response = await fetch("/api/admin/fransize/cabinet/image", { method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${session.access_token}` }, body: form });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true || typeof data.path !== "string") throw new Error(data?.error || "Attēls nav saglabāts.");
    return data.path as string;
  }
  const HeaderTag = scope === "partner" && !legacy ? "h1" : "p";
  return <div className="min-h-[70vh] bg-gray-50"><div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div><Link href="/fransize" className="mb-3 flex w-fit items-center gap-3"><Image src="/images/franchise/izipizi-logo-zils.png" alt="IziPizi" width={96} height={36} className="h-9 w-24 object-contain" /><span className="text-sm text-gray-500">← Par franšīzi</span></Link><HeaderTag className="mt-2 text-xl font-extrabold text-[#192635]">{scope === "admin" ? "Franšīzes administrēšana" : "Partnera kabinets"}</HeaderTag><p className="mt-1 break-all text-xs text-gray-500">{session.user.email}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={secondaryClass} disabled={mutating || loading && !legacy} onClick={() => { retry.current = null; setSnapshot(null); setLoading(true); setError(""); setNotice(""); setRefresh(value => value + 1); }}>Atjaunot datus</button><button type="button" className={secondaryClass} disabled={mutating} onClick={async () => { await supabase.auth.signOut({ scope: "local" }); }}>Iziet</button></div>
    </header>
    <Navigation scope={scope} view={view} />
    {legacy ? scope === "admin" ? <FranchiseAdmin key={refresh} /> : <FranchiseCabinet key={refresh} /> : <>
      {loading && <PrivateLoading />}
      {!loading && error && <div className="space-y-4"><Notice error>{error}{status === 401 && <> <Link className="underline" href="/fransize/login">Pieslēgties vēlreiz</Link>.</>}</Notice>
        {status === 503 && <Notice>Demonstrācijas dati netiek izmantoti. <Link href={scope === "admin" ? "/admin/fransize/pieteikumi" : "/fransize/kabinets/pieteikums"} className="font-semibold underline">Atvērt esošo pieteikumu sadaļu</Link>.</Notice>}
        {view === "overview" && scope === "partner" && status === 503 && <FranchiseCabinet />}
      </div>}
      {!loading && snapshot && <div className="space-y-6">
        {notice && <Notice>{notice}</Notice>}
        {scope === "partner" && !snapshot.profile && <Notice>Pirms daļu rezervācijas <Link className="font-semibold underline" href={withFranchiseSource("/fransize/kabinets/profils", source)}>aizpildi partnera profilu</Link>. Par jaunas vietas izveidi vai citu sadarbību vari <Link className="font-semibold underline" href={withFranchiseSource("/fransize/kabinets/pieteikums", source)}>iesniegt sadarbības pieteikumu</Link>.</Notice>}
        {scope === "admin" && <form className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4" method="GET">
          <label className="text-sm">Gads<input name="year" type="number" min="2020" max="2100" defaultValue={params?.get("year") ?? ""} className="input ml-2 w-24" /></label>
          <label className="text-sm">Mēnesis<input name="month" type="month" defaultValue={params?.get("month") ?? ""} className="input ml-2" /></label>
          {["partners", "reservations", "registry"].includes(view) && <label className="text-sm">Meklēt {view === "partners" ? "vārdu / e-pastu" : "dokumenta numuru"}<input name="search" maxLength={120} defaultValue={params?.get("search") ?? ""} className="input ml-2" /></label>}
          <label className="text-sm">Ieraksta UUID<input name="entityId" maxLength={36} defaultValue={selectedEntity ?? ""} className="input ml-2" /></label>
          <button className={secondaryClass} type="submit">Atlasīt</button>
        </form>}
        {scope === "admin" ? <AdminViews key={`${view}:${selectedEntity ?? ""}`} view={view as AdminView} snapshot={snapshot} execute={execute} onExport={onExport} onUpload={onUpload} photoUrl={photoUrl} entityId={selectedEntity} />
          : <PartnerViews key={`${view}:${selectedEntity ?? ""}`} view={view as PartnerView} snapshot={snapshot} execute={execute} onExport={onExport} photoUrl={photoUrl} entityId={selectedEntity} />}
        {view === "overview" && <ScenarioPanel snapshot={snapshot} />}
      </div>}
    </>}
    <footer className="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-gray-200 pt-4 text-xs text-gray-500"><span>IziPizi partnerība</span><Link className="underline" href="/privatums">Privātuma politika</Link><Link className="underline" href="/fransize">Par franšīzi</Link><Link className="underline" href="/">Atgriezties tirgū</Link></footer>
  </div></div>;
}
