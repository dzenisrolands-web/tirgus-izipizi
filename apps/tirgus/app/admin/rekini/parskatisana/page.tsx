"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { invoiceReviewRequest } from "@/lib/invoice-review-client";
import type { ReviewEdit, ReviewView } from "@/lib/invoice/review";
import { previousPeriod } from "@/lib/invoice/period";

const eur = (value: number | null) => value === null ? "jāpārbauda" : `${(value / 100).toFixed(2)} €`;
type Action = { action: "approve" | "reject" | "reopen"; sellerId: string };
export default function InvoiceReviewPage() {
  return <Suspense fallback={<p className="p-6">Ielādē…</p>}><Review /></Suspense>;
}
function Review() {
  const params = useSearchParams();
  const period = params.get("period") ?? previousPeriod().start.toISOString().slice(0, 10);
  const [view, setView] = useState<ReviewView | null>(null);
  const [edits, setEdits] = useState<ReviewEdit[]>([]);
  const [why, setWhy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const requests = useRef({ value: 0 });
  const load = useCallback(async () => {
    const version = ++requests.current.value;
    setBusy(true);
    try {
      const data = await invoiceReviewRequest(period);
      if (version !== requests.current.value) return;
      setView(data.review);
      setEdits(data.review.edits.map(({ key, reason, changes }) => ({ key, reason, changes })));
      setWhy("");
      setConfirm(null);
      setError("");
    } catch (err) {
      if (version !== requests.current.value) return;
      setView(null);
      setEdits([]);
      setError(err instanceof Error ? err.message : "Datus neizdevās ielādēt.");
    } finally { if (version === requests.current.value) setBusy(false); }
  }, [period]);
  useEffect(() => {
    let active = true;
    const state = requests.current;
    queueMicrotask(() => { if (active) void load(); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (!active || !["SIGNED_OUT", "SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) return;
      state.value++;
      setView(null);
      setEdits([]);
      setConfirm(null);
      if (event === "SIGNED_OUT") { setBusy(false); setError("Sesija ir beigusies."); }
      else queueMicrotask(() => { if (active) void load(); });
    });
    return () => { active = false; state.value++; subscription.unsubscribe(); };
  }, [load]);
  const saved = view?.edits.map(({ key, reason, changes }) => ({ key, reason, changes })) ?? [];
  const dirty = JSON.stringify(edits) !== JSON.stringify(saved);
  function change(key: string, field: keyof ReviewEdit["changes"], value: string | number) {
    setConfirm(null);
    setMessage("");
    setEdits(current => {
      const previous = current.find(edit => edit.key === key);
      const next = { key, reason: "", changes: { ...previous?.changes, [field]: value } };
      return [...current.filter(edit => edit.key !== key), next];
    });
  }
  async function act(action: "save" | Action["action"], sellerId?: string) {
    if (!view) return;
    const version = requests.current.value;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const data = await invoiceReviewRequest(period, {
        revision: view.revision, sourceVersion: view.sourceVersion, action, reason: why, sellerId,
        ...(action === "save" ? { edits: edits.map(edit => ({ ...edit, reason: edit.reason || why })) } : {}),
      });
      if (version !== requests.current.value) return;
      await load();
      if (requests.current.value !== version + 1) return;
      setMessage(data.result?.invoiceId ? "Izveidota rēķina sagatave. Maksājums nav veikts."
        : action === "reject" ? "Grupa noraidīta; pārdošanas vēsture un norēķinu saistības saglabātas."
          : action === "reopen" ? "Grupa atvērta atkārtotai pārskatīšanai." : "Labojumi saglabāti. Pārbaudi jauno priekšskatījumu.");
    } catch (err) {
      if (version !== requests.current.value) return;
      setError(err instanceof Error ? err.message : "Darbība neizdevās.");
    } finally { if (version === requests.current.value) setBusy(false); }
  }
  const groups = view?.groups.filter(group => group.rejected === rejected) ?? [];
  const selected = view?.groups.find(group => group.sellerId === confirm?.sellerId);
  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <Link href="/admin/rekini" className="text-sm underline">← Rēķinu vēsture</Link>
      <h1 className="text-2xl font-extrabold">Neizrakstīto rēķinu pārskatīšana</h1>
      <form action="/admin/rekini/parskatisana" className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Perioda sākums (1. vai 16. datums)
          <input name="period" type="date" defaultValue={period} required className="input block" />
        </label>
        <button className="btn-outline" disabled={busy}>Atvērt periodu</button>
      </form>
      <p className="text-sm text-gray-600">Periods: {period}. Apstiprināšana izveido tikai sagatavi, nevis veic izmaksu.
        Noraidīšana neko nedzēš un nenoraksta. Pārskatīšanā saglabāts periods turpmāk jāapstrādā manuāli.</p>
      <button disabled={busy} onClick={() => { if (!dirty || window.confirm("Nesaglabātie labojumi tiks atmesti. Turpināt?")) void load(); }}
        className="btn-outline">Atjaunot priekšskatījumu</button>
      {busy && <p role="status">Apstrādā…</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
      {message && <p role="status" className="rounded-xl bg-green-50 p-3 text-green-900">{message}</p>}
      {view && <>
        <div className="flex flex-wrap gap-3">
          <button className="btn-outline" aria-pressed={!rejected} onClick={() => setRejected(false)}>Pārskatāmi</button>
          <button className="btn-outline" aria-pressed={rejected} onClick={() => setRejected(true)}>Noraidīti</button>
          <span className="text-sm text-gray-500">Versija {view.revision}</span>
        </div>
        <label className="block text-sm font-semibold">Labojuma vai lēmuma pamatojums
          <textarea value={why} onChange={event => { setWhy(event.target.value); setConfirm(null); }}
            maxLength={2000} className="input mt-1 min-h-20 w-full" placeholder="Norādi pamatojumu un pārbaudītā dokumenta atsauci" />
        </label>
        {dirty && <p className="text-sm font-semibold text-amber-800">Ir nesaglabāti labojumi. Pirms apstiprināšanas saglabā un pārbaudi pārrēķinu.</p>}
        <button className="btn-primary" disabled={busy || !dirty || why.trim().length < 3} onClick={() => void act("save")}>Saglabāt labojumus</button>
        {groups.length === 0 && <p>Šajā skatā grupu nav.</p>}
        {groups.map(group => (
          <section key={group.sellerId} className="space-y-4 rounded-2xl border bg-white p-4">
            <h2 className="break-words text-lg font-bold">{group.sellerName}</h2>
            <p className="text-sm">Bruto {eur(group.grossCents)} · komisija ar PVN {eur(group.commissionCents)} · izmaksājams {eur(group.netCents)}</p>
            {group.blockers.map(blocker => <p key={blocker} className="text-sm text-red-800">{blocker}</p>)}
            {view.lines.filter(line => group.keys.includes(line.key)).map((line, index) => {
              const edit = edits.find(edit => edit.key === line.key);
              const item = { ...line.item, ...edit?.changes };
              return <fieldset key={line.key} disabled={busy || line.frozen || rejected} className="min-w-0 space-y-3 rounded-xl bg-gray-50 p-3">
                <legend className="max-w-full break-words text-sm font-semibold">Pasūtījums {line.orderNumber ?? line.orderId} · pozīcija {index + 1}</legend>
                <details className="text-xs"><summary>Sākotnējie dati</summary><pre className="max-w-full overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(line.original, null, 2)}</pre></details>
                {line.frozen && <p className="text-xs text-amber-800">Pasūtījumam jau ir rēķins; labojumi bloķēti.</p>}
                {line.rejectionReason && <p className="text-sm text-red-800">Noraidīšanas iemesls: {line.rejectionReason}</p>}
                <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                  <label className="text-sm">Ražotājs
                    <select aria-label={`Ražotājs ${line.key}`} value={item.seller_id ?? ""} onChange={event => change(line.key, "seller_id", event.target.value)} className="input w-full min-w-0">
                      {!view.sellers.some(seller => seller.id === item.seller_id) && <option value={item.seller_id ?? ""}>Jāpiesaista pareizajam ražotājam</option>}
                      {view.sellers.map(seller => <option key={seller.id} value={seller.id}>{seller.name}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">PVN
                    <select aria-label={`PVN ${line.key}`} value={item.vat_rate ?? ""} onChange={event => change(line.key, "vat_rate", Number(event.target.value))} className="input w-full">
                      <option value="" disabled>Jāpārbauda</option>
                      {[0, 5, 12, 21].map(rate => <option key={rate} value={rate}>{rate}%</option>)}
                    </select>
                  </label>
                  <label className="text-sm">Preces nosaukums
                    <input aria-label={`Nosaukums ${line.key}`} value={item.title ?? ""} maxLength={500} onChange={event => change(line.key, "title", event.target.value)} className="input w-full" />
                  </label>
                  <label className="text-sm">Preces UUID atsauce
                    <input aria-label={`Prece ${line.key}`} value={item.listing_id ?? ""} onChange={event => change(line.key, "listing_id", event.target.value)} className="input w-full" />
                  </label>
                  <label className="text-sm">Cena EUR
                    <input aria-label={`Cena ${line.key}`} type="number" min="0.01" step="0.01" value={Number.isFinite(Number(item.price)) ? item.price : ""}
                      onChange={event => change(line.key, "price", Number(event.target.value))} className="input w-full" />
                  </label>
                  <label className="text-sm">Daudzums
                    <input aria-label={`Daudzums ${line.key}`} type="number" min="1" step="1" value={Number.isFinite(Number(item.quantity)) ? item.quantity : ""}
                      onChange={event => change(line.key, "quantity", Number(event.target.value))} className="input w-full" />
                  </label>
                </div>
                {line.blocker && <p className="text-sm text-red-800">{line.blocker}</p>}
                {edit && <button type="button" className="btn-outline text-xs"
                  onClick={() => setEdits(current => current.filter(value => value.key !== line.key))}>Atmest pozīcijas labojumus</button>}
              </fieldset>;
            })}
            <div className="flex flex-wrap gap-3">
              {rejected ? <button className="btn-outline" disabled={busy || dirty || why.trim().length < 3}
                onClick={() => setConfirm({ action: "reopen", sellerId: group.sellerId })}>Atvērt atkārtotai pārskatīšanai</button> : <>
                <button className="btn-primary" disabled={busy || dirty || group.blockers.length > 0 || why.trim().length < 3}
                  onClick={() => setConfirm({ action: "approve", sellerId: group.sellerId })}>Apstiprināt un izveidot sagatavi</button>
                <button className="btn-outline" disabled={busy || dirty || why.trim().length < 3}
                  onClick={() => setConfirm({ action: "reject", sellerId: group.sellerId })}>Noraidīt ar iemeslu</button>
              </>}
            </div>
          </section>
        ))}
        {confirm && selected && <section role="dialog" aria-modal="true" aria-label="Lēmuma apstiprināšana" className="sticky bottom-0 z-30 space-y-3 rounded-xl border-2 border-gray-900 bg-white p-4 shadow-xl">
          <p className="font-bold break-words">{selected.sellerName}: {confirm.action === "approve" ? `izveidot sagatavi par ${eur(selected.netCents)}` : confirm.action === "reject" ? "noraidīt grupu bez norakstīšanas" : "atvērt atkārtoti"}?</p>
          <p className="break-words text-sm">Pamatojums: {why}</p>
          <button className="btn-primary" disabled={busy} onClick={() => void act(confirm.action, confirm.sellerId)}>Apstiprināt lēmumu</button>
          <button className="btn-outline ml-3" disabled={busy} onClick={() => setConfirm(null)}>Atpakaļ</button>
        </section>}
        <section className="rounded-xl border p-4">
          <h2 className="font-bold">Izmaiņu un lēmumu vēsture</h2>
          {view.audit.length === 0 && <p className="text-sm">Saglabātu lēmumu vēl nav.</p>}
          {view.audit.map(entry => <details key={entry.id} className="my-3 text-sm">
            <summary className="break-words">{new Date(entry.created_at).toLocaleString("lv-LV")} · {entry.action} · {entry.reason}</summary>
            <p className="break-all">Autors: {entry.actor_id ?? "Automātiska ģenerēšana"}</p>
            <pre className="max-w-full overflow-auto whitespace-pre-wrap break-all">{JSON.stringify({ pirms: entry.before_value, pēc: entry.after_value }, null, 2)}</pre>
          </details>)}
        </section>
      </>}
    </div>
  );
}
