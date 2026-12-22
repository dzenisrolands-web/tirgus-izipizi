"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  type FranchiseAdminApplication, type FranchiseListResponse, type FranchiseReviewAction,
  type FranchiseReviewInput, type FranchiseStateResponse,
} from "@/lib/franchise-contract";
import { ApplicationDetails } from "./cabinet";
import {
  apiErrorText, fieldClass, FranchiseApiError, franchiseRequest, Notice,
  PrivateLoading, secondaryClass, useFranchiseSession,
} from "./shared";

const labels: Record<FranchiseReviewAction, string> = {
  approve: "Apstiprināt", reject: "Noraidīt", suspend: "Apturēt piekļuvi", resume: "Atjaunot piekļuvi",
};
const statusLabels = { pending: "Izskatīšanā", approved: "Apstiprināts", rejected: "Noraidīts" };

export function FranchiseAdmin() {
  const { session } = useFranchiseSession();
  if (session === undefined) return <PrivateLoading />;
  if (!session) return <div className="p-6"><Notice error>Nepieciešama pieslēgšanās. <Link href="/login?next=%2Fadmin%2Ffransize" className="underline">Pieslēgties</Link></Notice></div>;
  return <AdminSession key={session.user.id} session={session} />;
}

function AdminSession({ session }: { session: Session }) {
  const [items, setItems] = useState<FranchiseAdminApplication[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [decision, setDecision] = useState<{ item: FranchiseAdminApplication; action: FranchiseReviewAction } | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const inFlight = useRef(false);
  const listInFlight = useRef(false);
  const listController = useRef<AbortController | null>(null);
  const retry = useRef<{ fingerprint: string; body: FranchiseReviewInput } | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (listInFlight.current) return;
    listInFlight.current = true;
    const controller = new AbortController();
    listController.current = controller;
    try {
      const result = await franchiseRequest<FranchiseListResponse>(
        `/api/admin/fransize${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        session.access_token, undefined, controller.signal,
      );
      if (!controller.signal.aborted && result.ok) {
        setItems(current => cursor ? [...current.filter(item => !result.items.some(next => next.id === item.id)), ...result.items] : result.items);
        setNextCursor(result.nextCursor); setLoaded(true);
      }
    } catch (cause) {
      if (!controller.signal.aborted) { setError(apiErrorText(cause)); if (!cursor) { setItems([]); setLoaded(false); } }
    } finally {
      if (!controller.signal.aborted) { setLoading(false); listInFlight.current = false; }
    }
  }, [session.access_token]);

  useEffect(() => {
    const controller = new AbortController();
    listInFlight.current = true;
    franchiseRequest<FranchiseListResponse>("/api/admin/fransize", session.access_token, undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && result.ok) {
          setItems(result.items); setNextCursor(result.nextCursor); setLoaded(true);
        }
      }).catch(cause => {
        if (!controller.signal.aborted) { setItems([]); setLoaded(false); setError(apiErrorText(cause)); }
      }).finally(() => {
        if (!controller.signal.aborted) { setLoading(false); listInFlight.current = false; }
      });
    return () => { controller.abort(); listController.current?.abort(); listInFlight.current = false; };
  }, [session.access_token]);

  function choose(item: FranchiseAdminApplication, action: FranchiseReviewAction) {
    if (inFlight.current || loading || decision) return;
    setDecision({ item, action }); setReason(""); setConfirmed(false); setError(""); setNotice(""); retry.current = null;
  }
  function cancel() {
    if (inFlight.current) return;
    setDecision(null); setReason(""); setConfirmed(false); retry.current = null;
  }
  async function review(event: React.FormEvent) {
    event.preventDefault();
    if (!decision || !confirmed || inFlight.current || reason.trim().length < 3) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const input = { applicationId: decision.item.id, action: decision.action, reason: reason.trim(), expectedRevision: decision.item.revision };
      const fingerprint = JSON.stringify(input);
      if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, body: { ...input, requestId: crypto.randomUUID() } };
      await franchiseRequest<FranchiseStateResponse>("/api/admin/fransize", session.access_token, retry.current.body);
      setDecision(null); retry.current = null; setConfirmed(false);
      setNotice("Lēmums saglabāts. Pieprasām aktuālo sarakstu no servera.");
      setLoading(true);
      await load();
    } catch (cause) {
      setError(apiErrorText(cause));
      if (cause instanceof FranchiseApiError && cause.status === 409) {
        setDecision(null); retry.current = null; setConfirmed(false);
        setLoading(true);
        await load();
      }
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <div className="mx-auto max-w-6xl px-4 py-8 sm:p-8">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Partnerība</p><h1 className="mt-2 text-2xl font-extrabold text-gray-900 sm:text-3xl">Franšīzes pieteikumi</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-gray-500">Izvērtē pieteikumus un pārvaldi dalības statusu. Lēmumi nemaina lietotāja pircēja vai ražotāja lomu. Šeit nav līgumu vai finanšu pārskatu.</p></div><button className={secondaryClass} type="button" disabled={loading || busy || Boolean(decision)} onClick={() => { setError(""); setNotice(""); setLoading(true); void load(); }}>Atjaunot sarakstu</button></div>
    <div className="mt-6 space-y-5">
      {error && <Notice error>{error} <Link href="/login?next=%2Fadmin%2Ffransize" className="underline">Pieslēgšanās</Link></Notice>}
      {notice && <Notice>{notice}</Notice>}
      {decision && <section className="rounded-3xl border-2 border-amber-200 bg-white p-5 sm:p-7" aria-labelledby="review-title">
        <h2 id="review-title" className="text-lg font-bold text-gray-900">{labels[decision.action]}: {decision.item.contactName}</h2>
        <p className="mt-2 break-all text-sm text-gray-500">{decision.item.email} · versija {decision.item.revision}</p>
        <form onSubmit={review} className="mt-5 space-y-4"><fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm font-medium text-gray-700" htmlFor="franchise-reason">Lēmuma pamatojums *<textarea id="franchise-reason" required minLength={3} maxLength={1000} rows={3} value={reason} onChange={e => { setReason(e.target.value); setConfirmed(false); }} className={fieldClass} aria-describedby="reason-help" /></label>
          <p id="reason-help" className="text-xs text-gray-500">3–1000 rakstzīmes. Pamatojums ir redzams pieteicējam; neiekļauj sensitīvus iekšējos datus.</p>
          <label className="flex items-start gap-3 text-sm leading-6 text-gray-700"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0" /><span>Apstiprinu darbību “{labels[decision.action]}” šim pieteikumam un esmu pārbaudījis pamatojumu.</span></label>
          <div className="flex flex-wrap gap-3"><button type="submit" disabled={busy || !confirmed || reason.trim().length < 3} className="btn-primary">{busy ? "Saglabājam…" : "Apstiprināt lēmumu"}</button><button type="button" disabled={busy} onClick={cancel} className={secondaryClass}>Atcelt</button></div>
        </fieldset></form>
      </section>}
      {loading && <Notice>Ielādējam pieteikumus…</Notice>}
      {loaded && !loading && items.length === 0 && <div className="rounded-3xl border border-dashed border-gray-200 p-10 text-center text-sm text-gray-500">Pieteikumu pagaidām nav.</div>}
      {items.map(item => <AdminApplicationCard key={item.id} item={item} disabled={busy || loading || Boolean(decision)} onChoose={choose} />)}
      {nextCursor && <button className={`${secondaryClass} w-full`} type="button" disabled={loading || busy || Boolean(decision)} onClick={() => { setError(""); setLoading(true); void load(nextCursor); }}>Ielādēt vēl</button>}
    </div>
  </div>;
}

function AdminApplicationCard({ item, disabled, onChoose }: {
  item: FranchiseAdminApplication; disabled: boolean;
  onChoose: (item: FranchiseAdminApplication, action: FranchiseReviewAction) => void;
}) {
  return <article className="rounded-3xl border border-gray-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-gray-900">{item.contactName}</h2><p className="mt-1 break-all text-sm text-gray-500">{item.email}</p></div><span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">{item.membershipStatus === "suspended" ? "Piekļuve apturēta" : statusLabels[item.status]}</span></div>
        <p className="mt-3 text-xs text-gray-400">Iesniegts: {new Date(item.submittedAt).toLocaleString("lv-LV")} · versija {item.revision}</p>
        <ApplicationDetails application={item} />
        {item.decisionReason && <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-3 text-sm text-gray-600"><strong>Pēdējais pamatojums: </strong>{item.decisionReason}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {item.status === "pending" && !item.membershipStatus && (["approve", "reject"] as const).map(action => <button key={action} type="button" disabled={disabled} onClick={() => onChoose(item, action)} className={secondaryClass}>{labels[action]}</button>)}
          {item.status === "approved" && item.membershipStatus && <button type="button" disabled={disabled} onClick={() => onChoose(item, item.membershipStatus === "active" ? "suspend" : "resume")} className={secondaryClass}>{labels[item.membershipStatus === "active" ? "suspend" : "resume"]}</button>}
        </div>
      </article>;
}
