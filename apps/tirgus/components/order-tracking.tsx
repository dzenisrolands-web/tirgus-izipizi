"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { openLockers } from "@/lib/locker-policy";
import { useTrackingClock } from "@/lib/use-tracking-clock";
import { ShippingLabel } from "@/components/shipping-label";
import { SIZES, type LabelData } from "@/lib/shipping";
import { rigaTimeToIso, trackingHeadline, trackingLabels, trackingSummary, trackingTime,
  type TrackingOrder, type TrackingShipment } from "@/lib/order-tracking-model";

async function sessionHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}
export function TrackingEntryLink({ admin = false, orderNumber }: { admin?: boolean; orderNumber?: string }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/order-tracking/config", { cache: "no-store" }).then(r => r.json())
      .then(data => { if (active) setEnabled(data.enabled === true); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return enabled ? <a href={orderNumber ? `/pasutijums/${encodeURIComponent(orderNumber)}` : admin ? "/admin/piegades" : "/dashboard/piegades"}
    className="mb-5 block rounded-xl bg-brand-50 p-4 font-semibold text-brand-800">
    {orderNumber ? "Sekot šī pasūtījuma piegādei →" : "Piegāžu plāns: apstiprinājumi, solītie laiki un gatavība pakomātā →"}
  </a> : null;
}

export function ShipmentCard({ shipment: s, now = 0, manageCode = false }: {
  shipment: TrackingShipment; now?: number; manageCode?: boolean;
}) {
  const location = s.destination;
  const locker = openLockers.find(l => l.id === location.locker_id);
  const expired = s.state === "ready" && !!s.collectBy && Date.parse(s.collectBy) <= now;
  return <article className={`rounded-2xl border bg-white p-5 ${s.state === "ready" ? "border-green-400" : "border-gray-200"}`}>
    <h2 className="font-bold text-gray-900">{s.sellerName}</h2>
    <p className="mt-1 font-semibold text-brand-800">
      {expired ? "Saņemšanas termiņš beidzies — sazinies ar atbalstu" :
        s.method !== "locker" && s.state === "collected" ? "Piegādāts uz adresi" : trackingLabels[s.state]}
    </p>
    <ul className="my-3 space-y-1 text-sm">{s.items.map(i =>
      <li key={i.itemIndex}>{i.title} × {i.quantity}</li>)}</ul>
    <p className="text-sm font-semibold">{location.locker_name ?? location.address ?? "Saņemšanas vieta"}</p>
    <p className="text-sm text-gray-600">{location.locker_address ?? location.city} {location.locker_city}</p>
    {locker && <p className="text-xs text-gray-500">Darba laiks: {locker.hours}</p>}
    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      [location.locker_address ?? location.address, location.locker_city ?? location.city].filter(Boolean).join(", "))}`}
      target="_blank" rel="noopener noreferrer" className="text-sm text-brand-700 underline">Atvērt kartē</a>
    <dl className="mt-3 space-y-1 text-sm">
      <div><dt className="inline text-gray-500">Apstiprināts: </dt><dd className="inline">{trackingTime(s.confirmedAt)}</dd></div>
      <div><dt className="inline text-gray-500">Solīts gatavs: </dt><dd className="inline">{trackingTime(s.promisedReadyAt)}</dd></div>
      {s.handedOverAt && <div><dt className="inline text-gray-500">Nodots piegādei: </dt><dd className="inline">{trackingTime(s.handedOverAt)}</dd></div>}
      {s.readyAt && <div><dt className="inline text-gray-500">Faktiski piegādāts: </dt><dd className="inline">{trackingTime(s.readyAt)}</dd></div>}
    </dl>
    {s.promisedReadyAt && !s.promiseVerified && <p className="mt-1 text-xs text-amber-800">
      Ražotāja aplēse — vēl jāapstiprina loģistikai.</p>}
    {manageCode && s.method === "locker" && ["preparing","handed_over"].includes(s.state) && (
      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
        <p className="text-sm font-semibold">Superadmina manuāli piešķirtais pakomāta kods</p>
        {s.lockerCode ? <>
          <p className="mt-2 font-mono text-xl font-bold">Pakomāta kods: {s.lockerCode}</p>
          {s.codeAssignedAt && <p className="text-xs text-gray-600">Piešķirts: {trackingTime(s.codeAssignedAt)}</p>}
          <p className="mt-2 text-xs">Saņēmējs kodu vēl neredz. Tas kļūs pieejams pēc faktiskas ievietošanas apstiprināšanas.</p>
        </> : <p className="mt-2 text-sm">Gaida superadmina ievadīto kodu. Bez tā sūtījumu nevar atzīmēt kā ievietotu pakomātā.</p>}
        <p className="mt-2 text-xs text-gray-600">Šī sistēma neveic īsto pakomāta rezervāciju; kods manuāli iegūts ārējā sistēmā.</p>
      </div>
    )}
    {s.state === "ready" && <div className="mt-4 rounded-xl bg-green-50 p-4">
      <p className="font-bold">Saņem līdz {trackingTime(s.collectBy)}</p>
      {s.lockerCode && !expired ? <p className="mt-2 text-xl font-bold">PIN: {s.lockerCode}</p>
        : <p className="text-sm">PIN nav pieejams vai saņemšanas termiņš beidzies. Sazinies ar atbalstu.</p>}
      <p className="mt-1 text-xs">Ievietošanu manuāli apstiprinājis ražotājs vai operators.</p>
    </div>}
    {s.issue && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{s.issue}</p>}
    <p className="mt-3 text-xs text-gray-500">Visi laiki norādīti pēc Rīgas laika.</p>
  </article>;
}

export function BuyerTracking({ orderNumber }: { orderNumber: string }) {
  const [order, setOrder] = useState<TrackingOrder | null>(null);
  const [message, setMessage] = useState("Ielādējam pasūtījumu…");
  const [updated, setUpdated] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const accessToken = useRef<string | null>(null);
  const now = useTrackingClock();
  const load = useCallback(async (signal?: AbortSignal) => {
    if (accessToken.current) {
      const exchange = await fetch("/api/order-tracking/access", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: accessToken.current }), credentials: "same-origin", signal,
      });
      const access = await exchange.json();
      if (!exchange.ok || access.orderNumber !== orderNumber) throw new Error("Saite nederīga, atsaukta vai beigusies.");
      accessToken.current = null;
    }
    const res = await fetch(`/api/order-tracking/${encodeURIComponent(orderNumber)}`, {
      headers: await sessionHeaders(), credentials: "same-origin", cache: "no-store", signal,
    });
    const data = await res.json();
    if (signal?.aborted) return;
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) { setOrder(null); setBooted(false); }
      setLegacy(data.legacy === true);
      throw new Error(data.error ?? "Datus neizdevās atjaunot.");
    }
    setOrder(data.order); setMessage(""); setUpdated(new Date().toISOString());
  }, [orderNumber]);
  useEffect(() => {
    const controller = new AbortController();
    async function start() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const token = params.get("access");
      if (token) accessToken.current = token;
      // Clear token before auth, map links, analytics or further navigation.
      window.history.replaceState(null, "", window.location.pathname);
      await load(controller.signal);
      if (!controller.signal.aborted) setBooted(true);
    }
    start().catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load(controller.signal).catch(error => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    }, 25_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load, orderNumber]);
  async function renew() {
    try {
      const res = await fetch("/api/order-tracking/renew", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber }) });
      const data = await res.json(); setMessage(data.message ?? data.error);
    } catch { setMessage("Pieprasījumu neizdevās nosūtīt."); }
  }
  const summary = order ? trackingSummary(order.shipments, now) : null;
  return <div className="mx-auto max-w-3xl px-4 py-8">
    <h1 className="text-2xl font-extrabold">Tavs pasūtījums</h1>
    <p className="mt-2 text-xs text-gray-500">Šī saite ir privāta — nepārsūti to personām, kurām nedrīkst būt piekļuve pasūtījumam.</p>
    <p className="mt-2 break-all font-mono text-sm">{orderNumber}</p>
    {message && <p role="status" className="my-4 rounded-xl bg-amber-50 p-4">{message}</p>}
    {order && summary && <>
      <div className="my-5 rounded-2xl bg-brand-50 p-5">
        <p className="text-sm">{order.paymentStatus === "paid" ? "Apmaksāts" : "Gaida apmaksu vai maksājuma pārbaudi"}</p>
        <p className="mt-1 text-xl font-bold">{trackingHeadline(summary)}</p>
        <p className="text-sm">Saņemtas: {summary.collected} · Atceltas: {summary.cancelled}</p>
        {summary.overdue > 0 && <p className="mt-2 text-amber-900">Daļai pasūtījuma solītais laiks ir pagājis. Gaidām precizējumu.</p>}
        {summary.expired > 0 && <p className="mt-2 font-semibold text-red-800">Daļai pasūtījuma saņemšanas termiņš ir beidzies. Pirms braukšanas sazinies ar atbalstu.</p>}
        {summary.earliestCollectBy && summary.waiting > 0 && <p className="mt-2 font-semibold text-amber-900">
          Vari saņemt gatavās daļas jau tagad. Gaidot pārējās, nepalaid garām pirmo saņemšanas termiņu: {trackingTime(summary.earliestCollectBy)}.
        </p>}
      </div>
      <div className="space-y-4">{order.shipments.map(s => <ShipmentCard key={s.id} shipment={s} now={now} />)}</div>
    </>}
    <div className="mt-6 flex flex-wrap gap-4">
      <button onClick={() => load().catch(e => setMessage(e.message))} className="btn-primary">Atjaunot</button>
      {!booted && <button onClick={renew} className="rounded-xl border px-4 py-2">Nosūtīt jaunu saiti uz pirkuma e-pastu</button>}
      <a href="/login?next=/profils/pasutijumi" className="underline">Pieslēgties savam kontam</a>
      {legacy && <a href={`/cart/success?order=${encodeURIComponent(orderNumber)}`} className="underline">Atvērt iepriekšējo pasūtījuma skatu</a>}
      <a href="mailto:tirgus@izipizi.lv" className="underline">Sazināties ar atbalstu</a>
    </div>
    {updated && <p className="mt-3 text-xs text-gray-500">Pēdējoreiz atjaunots: {trackingTime(updated)}</p>}
  </div>;
}

type AuditEvent = { id: string; shipment_id: string | null; kind: string; details: { reason?: string; source?: string }; created_at: string };
export function TrackingWorkspace({ requireAdmin = false }: { requireAdmin?: boolean }) {
  const [orders, setOrders] = useState<TrackingOrder[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [problems, setProblems] = useState<{ id: string; channel: string; outcome: string }[]>([]);
  const [admin, setAdmin] = useState(false);
  const [message, setMessage] = useState("Ielādējam piegādes…");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState<LabelData | null>(null);
  const now = useTrackingClock();
  const load = useCallback((signal?: AbortSignal) => (async () => {
    const res = await fetch(`/api/order-tracking/manage?page=${page}`, {
      headers: await sessionHeaders(), cache: "no-store", signal,
    });
    const data = await res.json();
    if (signal?.aborted) return;
    if (!res.ok || (requireAdmin && !data.admin)) {
      throw Object.assign(new Error(data.error ?? "Nav piekļuves vai funkcija nav ieslēgta."), {
        clearTrackingState: res.status === 401 || res.status === 403 || (res.ok && requireAdmin && !data.admin),
      });
    }
    return data;
  })().then(data => {
    if (signal?.aborted) return;
    setOrders(data.orders); setEvents(data.events); setProblems(data.problems);
    setAdmin(data.admin); setHasMore(data.hasMore); setMessage("");
  }).catch(error => {
    if (!signal?.aborted && error.clearTrackingState) { setOrders([]); setEvents([]); setProblems([]); setLabel(null); }
    throw error;
  }), [page, requireAdmin]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(e => { if (!controller.signal.aborted) setMessage(e.message); });
    const timer = setInterval(() => { if (document.visibilityState === "visible") {
      load(controller.signal).catch(e => { if (!controller.signal.aborted) setMessage(e.message); });
    } }, 30_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);
  async function act(s: TrackingShipment, command: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(command.action === "label" ? "/api/order-tracking/label" : "/api/order-tracking/manage", { method: "POST",
        headers: { "Content-Type": "application/json", ...await sessionHeaders() },
        body: JSON.stringify({ ...command, shipmentId: s.id, revision: s.revision }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error);
      if (data.label) setLabel(data.label);
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Neizdevās saglabāt."); }
    finally { setBusy(false); }
  }
  const rows = orders.flatMap(o => o.shipments.map(s => ({ o, s }))).filter(({ o, s }) => {
    if (search && !`${o.orderNumber} ${s.sellerName} ${s.destination.locker_name ?? ""}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === "late") return !!s.promisedReadyAt && !["ready","collected","cancelled"].includes(s.state) && Date.parse(s.promisedReadyAt) < now;
    if (filter === "due") return s.state === "ready" && !!s.collectBy && Date.parse(s.collectBy) < now + 6 * 3600000;
    return filter === "all" || s.state === filter;
  });
  return <div className="mx-auto max-w-5xl px-4 py-8">
    {label && <ShippingLabel label={label} onClose={() => setLabel(null)} />}
    <h1 className="text-2xl font-extrabold">Piegāžu plāns</h1>
    <p className="mt-2 text-sm text-gray-600">Solījums nav piegādes apliecinājums. “Gatavs” tikai klienta saņemšanas vietā.</p>
    {message && <p role="alert" className="my-4 rounded-xl bg-amber-50 p-4">{message}</p>}
    <div className="my-5 flex flex-wrap gap-3">
      <input className="input" aria-label="Meklēt piegādi" placeholder="Pasūtījums, ražotājs, pakomāts" value={search} onChange={e => setSearch(e.target.value)} />
      <select className="input" aria-label="Piegādes statuss" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">Visi</option>{Object.entries(trackingLabels).map(([v,l]) => <option key={v} value={v}>{l}</option>)}
        <option value="late">Kavētie solījumi</option><option value="due">Drīz beidzas saņemšanas termiņš</option>
      </select>
      <button onClick={() => load().catch(e => setMessage(e.message))} className="rounded-xl border px-4">Atjaunot</button>
    </div>
    {admin && problems.length > 0 && <div role="alert" className="my-4 rounded-xl bg-red-50 p-4">
      <h2 className="font-bold">Jāpārbauda paziņojumu nosūtīšana</h2>
      {problems.map(p => <p key={p.id} className="text-sm">{p.channel}: {p.outcome}</p>)}
    </div>}
    <div className="grid gap-4 md:grid-cols-2">{rows.map(({ o, s }) => <section key={s.id}>
      <p className="mb-2 font-mono text-sm">{o.orderNumber} · {o.paymentStatus === "paid" ? "Apmaksāts" : "Gaida apmaksu"}</p>
      <ShipmentCard shipment={s} now={now} manageCode />
      {admin && <button disabled={busy} onClick={() => act(s, { action: "revoke_link" })}
        className="my-2 rounded-xl border px-3 py-2 text-xs">Atsaukt klienta statusa saiti</button>}
      {o.paymentStatus === "paid" && !["cancelled","collected"].includes(s.state) &&
        <ShipmentActions shipment={s} admin={admin} busy={busy} onAction={c => act(s,c)} />}
      {admin && <details className="mt-2 rounded-xl border p-3 text-xs"><summary>Notikumu vēsture</summary>
        {events.filter(e => e.shipment_id === s.id).map(e => <p key={e.id} className="mt-2">
          {trackingTime(e.created_at)} · {e.kind} · {e.details.source} {e.details.reason}
        </p>)}
      </details>}
    </section>)}</div>
    {!rows.length && !message && <p>Šajā lapā un filtrā sūtījumu nav.</p>}
    <div className="mt-6 flex items-center gap-4">
      <button disabled={!page} onClick={() => setPage(p => p-1)} className="rounded-xl border px-4 py-2 disabled:opacity-40">Iepriekšējā</button>
      <span>Lapa {page+1}</span>
      <button disabled={!hasMore} onClick={() => setPage(p => p+1)} className="rounded-xl border px-4 py-2 disabled:opacity-40">Nākamā</button>
    </div>
  </div>;
}

function ShipmentActions({ shipment: s, admin, busy, onAction }: {
  shipment: TrackingShipment; admin: boolean; busy: boolean; onAction: (c: Record<string, unknown>) => Promise<void>;
}) {
  const [time, setTime] = useState("");
  const [deadline, setDeadline] = useState("");
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [lockerId, setLockerId] = useState("");
  const [consented, setConsented] = useState(false);
  const [deposited, setDeposited] = useState(false);
  const [error, setError] = useState("");
  const [split, setSplit] = useState<Record<number, number>>({});
  const [size, setSize] = useState("M");
  const [fromLockerId, setFromLockerId] = useState("");
  async function act(action: string) {
    try {
      setError("");
      const command: Record<string, unknown> = { action, reason };
      if (action === "confirm" || action === "promise") command.promisedReadyAt = rigaTimeToIso(time);
      if (action === "assign_code") command.lockerCode = pin;
      if (action === "ready") Object.assign(command, { collectBy: rigaTimeToIso(deadline), atDestination: deposited });
      if (action === "move") Object.assign(command, { lockerId, buyerConsented: consented });
      if (action === "split") command.allocations = Object.entries(split).filter(([,q]) => q>0)
        .map(([i,q]) => ({ itemIndex: Number(i), quantity: q }));
      if (action === "label") Object.assign(command, { size, fromLockerId });
      await onAction(command);
    } catch (e) { setError(e instanceof Error ? e.message : "Nederīgi dati."); }
  }
  const button = (action: string, label: string, disabled = false) => <button disabled={busy || disabled} onClick={() => act(action)}
    className="rounded-xl border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-40">{label}</button>;
  return <div className="mt-2 space-y-3 rounded-xl border bg-gray-50 p-4">
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {["awaiting_confirmation","preparing","handed_over"].includes(s.state) && <div className="space-y-2">
      <label className="block text-xs">Kad būs klienta saņemšanas vietā? (Rīgas laiks)
        <input type="datetime-local" className="input mt-1 w-full" value={time} onChange={e => setTime(e.target.value)} /></label>
      {button(s.state === "awaiting_confirmation" ? "confirm" : "promise", s.state === "awaiting_confirmation" ? "Apstiprināt un saglabāt solījumu" : "Precizēt solījumu")}
    </div>}
    {admin && s.method === "locker" && ["preparing","handed_over"].includes(s.state) && <details>
      <summary className="cursor-pointer font-semibold">Superadmins: manuāli piešķirt pakomāta kodu</summary>
      <p className="my-2 text-xs">Vispirms veic īsto rezervāciju ārējā pakomātu sistēmā. Šeit tikai ievadi tur iegūto kodu; saglabāšana nenozīmē rezervāciju vai preces ievietošanu.</p>
      <label className="block text-sm">Ārējā sistēmā iegūtais pakomāta kods
        <input value={pin} onChange={e => setPin(e.target.value)} maxLength={32} className="input my-2 w-full" autoComplete="off" />
      </label>
      {s.lockerCode && <p className="mb-2 text-xs">Labošanai vai noņemšanai zemāk norādi iemeslu. Īstā rezervācija šeit netiek atcelta.</p>}
      {button("assign_code", s.lockerCode ? "Labot piešķirto kodu" : "Piešķirt kodu ražotājam", !pin.trim())}
      {s.lockerCode && button("clear_code", "Noņemt kodu no sūtījuma")}
    </details>}
    {s.state === "preparing" && button("handover", "Nodots kurjeram / pārvadāšanai")}
    {s.state !== "awaiting_confirmation" && <details><summary>Drukājams pavaddokuments</summary>
      <p className="my-2 text-xs">Druka nemaina statusu un nav pakomāta rezervācija. Pārbaudi temperatūru un sadali atšķirīgus režīmus atsevišķos iepakojumos.</p>
      <label className="block text-xs">Izmērs un temperatūra<select className="input my-2 w-full" value={size} onChange={e => setSize(e.target.value)}>
        {SIZES.map(s => <option key={s.id} value={s.id}>{s.label} · {s.temp}</option>)}
      </select></label>
      <label className="block text-xs">Nodošanas vieta<select className="input my-2 w-full" value={fromLockerId} onChange={e => setFromLockerId(e.target.value)}>
        <option value="">Paņemšana pie ražotāja</option>{openLockers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select></label>
      {button("label","Sagatavot pavaddokumentu")}
    </details>}
    {s.method === "locker" && ["preparing","handed_over"].includes(s.state) && <details>
      <summary className="cursor-pointer font-semibold">Ievietots klienta saņemšanas pakomātā</summary>
      <p className="mt-2 text-xs">Neizmanto, ja prece vēl tikai izcelsmes pakomātā vai ceļā. Pēc nodošanas pārvadāšanai apstiprina operators.</p>
      <p className="mt-2 text-sm">{s.lockerCode ? "Tiks izmantots superadmina jau piešķirtais kods." : "Vispirms superadminam manuāli jāpiešķir pakomāta kods."}</p>
      <label className="mt-2 block text-xs">Saņemšanas termiņš (Rīgas laiks)<input type="datetime-local" value={deadline}
        onChange={e => setDeadline(e.target.value)} className="input mt-1 w-full" /></label>
      <label className="my-3 flex gap-2 text-sm"><input type="checkbox" checked={deposited} onChange={e => setDeposited(e.target.checked)} />
        Apstiprinu, ka viss šajā sūtījumā ir norādītajā klienta pakomātā.</label>
      {button("ready", "Atzīmēt gatavu saņemšanai", !s.lockerCode || !deposited || !deadline)}
    </details>}
    {s.state === "ready" && button("collect", "Apstiprināt faktisku saņemšanu")}
    {admin && s.method !== "locker" && button("deliver", "Apstiprināt piegādi uz adresi")}
    <label className="block text-xs">Iemesls / problēmas apraksts<input className="input mt-1 w-full" maxLength={500}
      value={reason} onChange={e => setReason(e.target.value)} /></label>
    {button("issue", "Ziņot par problēmu")}
    {admin && s.state !== "ready" && button("cancel", "Atcelt daļu — finanšu pārbaude atsevišķi")}
    {admin && s.method === "locker" && s.state !== "ready" && <details><summary>Mainīt pakomātu ar pircēja piekrišanu</summary>
      <select className="input my-2 w-full" value={lockerId} onChange={e => setLockerId(e.target.value)}>
        <option value="">Izvēlies pakomātu</option>{openLockers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      <label className="mb-2 flex gap-2 text-sm"><input type="checkbox" checked={consented} onChange={e => setConsented(e.target.checked)} />
        Pircējs ir piekritis maiņai; iemeslā norādīta vienošanās atsauce.</label>
      {button("move", "Saglabāt saskaņoto pakomātu")}
    </details>}
    {["awaiting_confirmation","preparing"].includes(s.state) && !s.lockerCode && <details><summary>Sadalīt atsevišķā iepakojumā</summary>
      <p className="my-2 text-xs">Norādi daudzumus, kurus pārcelt uz jaunu iepakojumu. Pārējais paliks šeit.</p>
      {s.items.map(i => <label key={i.itemIndex} className="my-2 block text-xs">{i.title}
        <input type="number" className="input ml-2 w-24" min={0} max={i.quantity} value={split[i.itemIndex] ?? 0}
          onChange={e => setSplit(p => ({ ...p, [i.itemIndex]: Number(e.target.value) }))} /></label>)}
      {button("split", "Izveidot otru iepakojumu")}
    </details>}
  </div>;
}
