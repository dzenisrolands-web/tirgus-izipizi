"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  FRANCHISE_HOME, FRANCHISE_INTERESTS, FRANCHISE_LOGIN, FRANCHISE_REGISTER,
  type FranchiseApplication, type FranchiseApplicationInput, type FranchiseState, type FranchiseStateResponse,
} from "@/lib/franchise-contract";
import { withFranchiseSource } from "@/lib/franchise-attribution";
import { trackFranchiseSubmission } from "@/lib/franchise-analytics";
import { FRANCHISE_OFFER } from "@/lib/franchise-offer";
import {
  apiErrorText, Contact, fieldClass, FranchiseApiError, franchiseRequest,
  LoginNotice, Notice, PrivateLoading, secondaryClass, useFranchiseSession, useFranchiseReadiness, useFranchiseSource,
  useNativeCabinetReadiness,
} from "./shared";

export function FranchiseCabinet() {
  const { session, authError } = useFranchiseSession();
  if (session === undefined) return <PrivateLoading />;
  if (!session) return <div className="mx-auto max-w-3xl px-4 py-12">{authError && <Notice error>Neizdevās pārbaudīt sesiju.</Notice>}<LoginNotice /></div>;
  return <CabinetSession key={session.user.id} session={session} />;
}

export function FranchiseApplicationEntry() {
  const { session } = useFranchiseSession();
  const ready = useFranchiseReadiness();
  const source = useFranchiseSource();
  if (session === undefined || ready === null) return <Notice>Pārbaudām pieteikumu pakalpojuma pieejamību…</Notice>;
  if (!ready) return <Notice>Partneru pieteikumu pieņemšana pašlaik nav pieejama. Sazinies ar mums pa tālruni vai e-pastu; pieteikums nav nosūtīts.</Notice>;
  if (session) return <CabinetSession key={session.user.id} session={session} embedded />;
  return <div className="space-y-4 rounded-2xl bg-white p-6 text-gray-800">
    <p className="text-sm leading-6">Lai droši iesniegtu pieteikumu un vēlāk redzētu tā statusu, izmanto esošo tirgus kontu vai izveido to. Pieteikuma iesniegšana nav līgums vai maksājums.</p>
    <Link className="btn-primary block text-center focus-visible:outline focus-visible:outline-2" href={withFranchiseSource(FRANCHISE_REGISTER, source)}>Izveidot kontu un pieteikties</Link>
    <Link className="block text-center font-semibold underline focus-visible:outline focus-visible:outline-2" href={withFranchiseSource(FRANCHISE_LOGIN, source)}>Jau ir konts? Pieslēgties</Link>
  </div>;
}

function CabinetSession({ session, embedded = false }: { session: Session; embedded?: boolean }) {
  const financialReady = useNativeCabinetReadiness();
  const [state, setState] = useState<FranchiseState | null>(null);
  const [error, setError] = useState("");
  const [unauthorized, setUnauthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    franchiseRequest<FranchiseStateResponse>("/api/fransize/application", session.access_token, undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && result.ok) { setState(result.state); setUnauthorized(false); }
      })
      .catch(cause => {
        if (!controller.signal.aborted) { setState(null); setError(apiErrorText(cause)); setUnauthorized(cause instanceof FranchiseApiError && cause.status === 401); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session.access_token, refresh]);

  function reload() { setLoading(true); setState(null); setError(""); setSaved(false); setRefresh(value => value + 1); }
  if (loading) return <PrivateLoading />;
  const application = state?.application;
  const suspended = state?.membership?.status === "suspended";
  const editable = state && !state.membership && (!application || application.status === "rejected");
  const status = suspended ? "Piekļuve apturēta" : application?.status === "approved" ? "Pieteikums apstiprināts" : application?.status === "pending" ? "Pieteikums izskatīšanā" : application?.status === "rejected" ? "Pieteikums noraidīts" : "Sagatavo savu pieteikumu";
  const Heading = embedded ? "h3" : "h1";
  return <div className={embedded ? "rounded-2xl bg-gray-50 text-gray-900" : "min-h-[60vh] bg-gray-50"}><div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
    <Link href={FRANCHISE_HOME} className="text-sm text-gray-500 hover:underline">← Par partnerību</Link>
    <div className="mt-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Partneru kabinets</p><Heading className="mt-3 text-3xl font-extrabold text-gray-900">Tava iecere. Nākamais solis.</Heading><p className="mt-3 break-all text-sm text-gray-500">{session.user.email}</p></div><button type="button" onClick={reload} className={secondaryClass}>Atjaunot statusu</button></div>
    <div className={embedded ? "mt-6" : "mt-8 grid gap-6 lg:grid-cols-[1fr_280px]"}><div className="space-y-5">
      {error && <Notice error>{error}{unauthorized && <> <Link href={FRANCHISE_LOGIN} className="font-semibold underline">Pieslēgties</Link></>}</Notice>}
      {saved && <Notice>Pieteikums ir saglabāts. Aktuālais statuss redzams zemāk.</Notice>}
      <p className="rounded-2xl bg-white p-4 text-sm leading-6 text-gray-600">{financialReady ? "Šeit ir sākotnējais sadarbības pieteikums. Finanšu sadaļu pieejamību nosaka profila apstiprinājums, identitātes pārbaude, NDA un konkrētās daļas īpašumtiesības." : FRANCHISE_OFFER.portalNotice} <Link href={FRANCHISE_HOME} className="font-semibold text-brand-700 underline">Pilns franšīzes piedāvājums</Link></p>
      {state && <section className="rounded-3xl border border-gray-100 bg-white p-6 sm:p-8"><div className="flex flex-wrap items-center gap-3"><span className={`h-2.5 w-2.5 rounded-full ${suspended || application?.status === "rejected" ? "bg-amber-500" : "bg-brand-500"}`} /><h2 className="text-xl font-bold text-gray-900">{status}</h2></div>
        <p className="mt-3 text-sm leading-7 text-gray-600">{suspended ? "Piekļuve partnerībai pašlaik ir apturēta. Sazinies ar mums par turpmākajiem soļiem." : application?.status === "approved" ? "Pieteikuma izskatīšana ir pabeigta. Par konkrēto sadarbību un nākamajiem soļiem sazinies ar mums." : application?.status === "pending" ? "Paldies par interesi! Izskatām tavu ieceri un sazināsimies. Iesniegtais pieteikums šobrīd nav rediģējams." : application?.status === "rejected" ? "Iepazīsties ar norādīto iemeslu. Vari precizēt informāciju un iesniegt pieteikumu atkārtoti, ne ātrāk kā minūti pēc iepriekšējās iesniegšanas." : "Pastāsti par sevi un sadarbības virzienu. Pieteikums nav līgums un pats par sevi nepiešķir partnera statusu."}</p>
        {application?.decisionReason && <div className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-4 text-sm text-gray-700"><strong>Lēmuma piezīme: </strong>{application.decisionReason}</div>}
        {application && !editable && <ApplicationDetails application={application} />}
      </section>}
      {editable && <ApplicationForm key={application?.revision ?? 0} application={application ?? null} token={session.access_token} onSaved={next => { setState(next); setSaved(true); setError(""); }} onConflict={() => { setSaved(false); reload(); setError("Dati bija mainījušies. Pārskati no servera atjaunoto stāvokli pirms atkārtotas iesniegšanas."); }} />}
    </div>{!embedded && <aside className="space-y-5"><div className="rounded-3xl border border-gray-100 bg-white p-6"><h2 className="mb-3 font-bold text-gray-900">Saziņai</h2><Contact /></div><div className="rounded-3xl border border-gray-100 bg-white p-6"><h2 className="font-bold text-gray-900">Partneru kabinets</h2><p className="mt-3 text-sm leading-7 text-gray-500">{financialReady ? "Finanšu sistēma ir aktivizēta. Profils, daļas un atskaites pieejamas atbilstoši pārbaudītajām tiesībām." : "Pieejams pieteikums un tā statuss. Finanšu sadaļas vēl nav aktivizētas."}</p>{financialReady && <Link href="/fransize/kabinets" className="mt-3 inline-block text-sm font-semibold underline">Atvērt kabinetu</Link>}<p className="mt-3 text-xs leading-6 text-gray-500">Tavas pircēja un ražotāja iespējas tirgū paliek nemainītas.</p></div></aside>}</div>
  </div></div>;
}

export function ApplicationDetails({ application }: { application: FranchiseApplication }) {
  const rows = [
    ["Kontaktpersona", application.contactName], ["Tālrunis", application.phone],
    ["Pilsēta", application.city], ["Sadarbības virziens", FRANCHISE_INTERESTS.find(item => item.value === application.interest)?.label ?? application.interest],
    ["Uzņēmums", application.company || "Nav norādīts"], ["Ziņa", application.message || "Nav norādīta"],
    ["Pieteikuma avots", application.source === "tirgus" ? "Tirgus" : "Tiešs apmeklējums"],
  ];
  return <dl className="mt-6 grid gap-4 border-t border-gray-100 pt-5 text-sm sm:grid-cols-2">{rows.map(([label, value]) => <div key={label} className={label === "Ziņa" ? "sm:col-span-2" : ""}><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words font-medium text-gray-800">{value}</dd></div>)}</dl>;
}

function ApplicationForm({ application, token, onSaved, onConflict }: {
  application: FranchiseApplication | null; token: string;
  onSaved: (state: FranchiseState) => void; onConflict: () => void;
}) {
  const [contactName, setContactName] = useState(application?.contactName ?? "");
  const [phone, setPhone] = useState(application?.phone ?? "");
  const [city, setCity] = useState(application?.city ?? "");
  const [interest, setInterest] = useState<FranchiseApplicationInput["interest"]>(application?.interest ?? FRANCHISE_INTERESTS[0].value);
  const [company, setCompany] = useState(application?.company ?? "");
  const [message, setMessage] = useState(application?.message ?? "");
  const [consent, setConsent] = useState(false);
  const source = useFranchiseSource();
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const retry = useRef<{ fingerprint: string; body: FranchiseApplicationInput } | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const input = { contactName: contactName.trim(), phone: phone.trim(), city: city.trim(), interest, company: company.trim(), message: message.trim(), consent, expectedRevision: application?.revision ?? 0, source: application?.source ?? source, website };
    if (!input.contactName || !input.city || !consent || (input.phone.match(/\d/g)?.length ?? 0) < 6) {
      setError("Norādi kontaktpersonu, pilsētu, tālruni ar vismaz 6 cipariem un piekrišanu saziņai."); return;
    }
    inFlight.current = true; setBusy(true); setError("");
    try {
      const fingerprint = JSON.stringify(input);
      if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, body: { ...input, requestId: crypto.randomUUID() } };
      const result = await franchiseRequest<FranchiseStateResponse>("/api/fransize/application", token, retry.current.body);
      if (result.ok) { if (result.submissionCreated === true) trackFranchiseSubmission(); retry.current = null; onSaved(result.state); }
    } catch (cause) {
      setError(apiErrorText(cause));
      if (cause instanceof FranchiseApiError && cause.status === 409) { retry.current = null; onConflict(); }
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="rounded-3xl border border-gray-100 bg-white p-6 sm:p-8"><h2 className="text-xl font-bold text-gray-900">{application ? "Precizēt pieteikumu" : "Sadarbības pieteikums"}</h2><p className="mt-2 text-sm text-gray-500">Ar * atzīmētie lauki ir obligāti. Nelūdzam maksājumu vai bankas datus.</p>
    <form onSubmit={submit} className="mt-6 space-y-5"><fieldset disabled={busy} className="space-y-5 disabled:opacity-70">
      {error && <Notice error>{error} <Link href={FRANCHISE_LOGIN} className="underline">Pieslēgšanās</Link></Notice>}
      <div className="hidden" aria-hidden="true"><label htmlFor="partner-website">Mājaslapa<input id="partner-website" name="website" autoComplete="off" tabIndex={-1} value={website} onChange={event => setWebsite(event.target.value)} /></label></div>
      <label className="block text-sm font-medium text-gray-700" htmlFor="contact-name">Kontaktpersona *<input id="contact-name" autoComplete="name" required maxLength={120} value={contactName} onChange={e => setContactName(e.target.value)} className={fieldClass} /></label>
      <div className="grid gap-5 sm:grid-cols-2"><label className="block text-sm font-medium text-gray-700" htmlFor="contact-phone">Tālrunis *<input id="contact-phone" type="tel" autoComplete="tel" required minLength={6} maxLength={40} value={phone} onChange={e => setPhone(e.target.value)} className={fieldClass} /></label><label className="block text-sm font-medium text-gray-700" htmlFor="contact-city">Pilsēta *<input id="contact-city" autoComplete="address-level2" required maxLength={120} value={city} onChange={e => setCity(e.target.value)} className={fieldClass} /></label></div>
      <label className="block text-sm font-medium text-gray-700" htmlFor="contact-interest">Sadarbības virziens *<select id="contact-interest" required value={interest} onChange={e => setInterest(e.target.value as FranchiseApplicationInput["interest"])} className={fieldClass}>{FRANCHISE_INTERESTS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <label className="block text-sm font-medium text-gray-700" htmlFor="contact-company">Uzņēmums <span className="font-normal text-gray-400">(nav obligāts)</span><input id="contact-company" autoComplete="organization" maxLength={200} value={company} onChange={e => setCompany(e.target.value)} className={fieldClass} /></label>
      <label className="block text-sm font-medium text-gray-700" htmlFor="contact-message">Tava iecere <span className="font-normal text-gray-400">(nav obligāta)</span><textarea id="contact-message" rows={5} maxLength={2000} value={message} onChange={e => setMessage(e.target.value)} className={`${fieldClass} resize-y`} /></label>
      <label className="flex items-start gap-3 text-sm leading-6 text-gray-600"><input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" /><span>Piekrītu norādīto datu apstrādei, lai IziPizi varētu izvērtēt pieteikumu un sazināties par sadarbību. <Link href="/privatums" className="underline">Privātuma politika</Link>.</span></label>
      <button type="submit" disabled={busy} className="btn-primary w-full sm:w-auto">{busy ? "Saglabājam…" : application ? "Iesniegt atkārtoti" : "Iesniegt pieteikumu"}</button>
    </fieldset></form>
  </section>;
}
