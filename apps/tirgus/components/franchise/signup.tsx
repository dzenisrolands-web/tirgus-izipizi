"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { safeInternalRedirect } from "@/lib/safe-redirect";
import { withFranchiseSource } from "@/lib/franchise-attribution";
import { FRANCHISE_CABINET, FRANCHISE_HOME, FRANCHISE_LOGIN } from "@/lib/franchise-contract";
import { Contact, fieldClass, Notice, PrivateLoading, secondaryClass, useFranchiseReadiness, useFranchiseSession, useFranchiseSource } from "./shared";

export function FranchiseSignup() {
  const { session } = useFranchiseSession();
  const ready = useFranchiseReadiness();
  const source = useFranchiseSource();
  const cabinetHref = withFranchiseSource(FRANCHISE_CABINET, source);
  const loginHref = withFranchiseSource(FRANCHISE_LOGIN, source);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [verification, setVerification] = useState(false);

  function callbackUrl() {
    return `${location.origin}/auth/callback?next=${encodeURIComponent(safeInternalRedirect(cabinetHref))}`;
  }

  async function signup(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || session || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (current.session) return;
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(), password, options: { emailRedirectTo: callbackUrl() },
      });
      if (signupError) throw signupError;
      setPassword("");
      if (!data.session) setVerification(true);
    } catch {
      setError("Kontu neizdevās izveidot. Ja konts jau ir, pieslēdzies vai atjauno paroli pieslēgšanās lapā.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function google() {
    if (!ready || session || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (current.session) return;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google", options: { redirectTo: callbackUrl() },
      });
      if (oauthError) throw oauthError;
    } catch { setError("Google pieslēgšanos neizdevās sākt. Mēģini vēlreiz vai izmanto e-pastu."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (session === undefined) return <PrivateLoading />;
  return <div className="bg-gradient-to-b from-brand-50 to-white px-4 py-12 sm:py-16"><div className="mx-auto max-w-lg">
    <Link href={withFranchiseSource(FRANCHISE_HOME, source)} className="text-sm text-gray-500 hover:underline">← Par partnerību</Link>
    <div className="mt-6 rounded-3xl border border-gray-100 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Pirmais solis</p>
      <h1 className="mt-3 text-2xl font-extrabold text-gray-900">Sāksim ar iepazīšanos</h1>
      <p className="mt-3 text-sm leading-6 text-gray-500">Konts un partnera pieteikums ir divi atsevišķi soļi. Konta izveide vēl nenozīmē pieteikuma iesniegšanu vai partnerības apstiprinājumu.</p>
      <div className="mt-6 space-y-5">
        {session ? <><Notice>Konts ir pieslēgts. Turpini uz kabinetu, lai apskatītu vai sagatavotu pieteikumu. Esošās tirgus lomas paliek nemainītas.</Notice><Link href={cabinetHref} className="btn-primary block text-center">Turpināt uz pieteikumu</Link></> :
          verification ? <Notice>Pārbaudi savu e-pastu un apstiprini adresi, ja saņemta apstiprinājuma saite. Pēc tam pieslēdzies. Ja šim e-pastam konts jau ir, izmanto pieslēgšanos vai paroles atjaunošanu. Partnera pieteikums vēl nav iesniegts.</Notice> :
          ready === null ? <Notice>Pārbaudām pieteikumu pakalpojuma pieejamību…</Notice> :
          !ready ? <><Notice>Partneru reģistrācija un pieteikumu pieņemšana pašlaik nav pieejama. Esošajā kontā vari pieslēgties; par sadarbību sazinies ar mums.</Notice><Contact /></> :
          <>
            {error && <Notice error>{error}</Notice>}
            <button type="button" onClick={google} disabled={busy} className={`${secondaryClass} w-full`}>Turpināt ar Google</button>
            <div className="flex items-center gap-3 text-xs text-gray-400"><span className="h-px flex-1 bg-gray-100" />vai ar e-pastu<span className="h-px flex-1 bg-gray-100" /></div>
            <form onSubmit={signup} className="space-y-4">
              <label className="block text-sm font-medium text-gray-700" htmlFor="franchise-email">E-pasts<input id="franchise-email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={event => setEmail(event.target.value)} className={fieldClass} /></label>
              <div><label className="block text-sm font-medium text-gray-700" htmlFor="franchise-password">Parole</label><div className="relative"><input id="franchise-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} className={`${fieldClass} pr-12`} aria-describedby="franchise-password-help" /><button type="button" aria-label={showPassword ? "Paslēpt paroli" : "Parādīt paroli"} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)} className="absolute bottom-3 right-3 text-gray-500">{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div><p id="franchise-password-help" className="mt-2 text-xs text-gray-500">Vismaz 8 rakstzīmes.</p></div>
              <p className="text-xs leading-6 text-gray-500">Par datu apstrādi lasi <Link href="/privatums" className="underline">privātuma politikā</Link>. Pieteikuma kontaktinformāciju norādīsi pēc pieslēgšanās.</p>
              <button type="submit" disabled={busy} className="btn-primary flex w-full items-center justify-center gap-2">{busy && <Loader2 size={16} className="animate-spin" />}Izveidot kontu</button>
            </form>
          </>}
        {!session && <p className="text-center text-sm text-gray-600">Jau ir konts? <Link href={loginHref} className="font-semibold text-brand-700 underline">Pieslēgties</Link></p>}
      </div>
    </div>
  </div></div>;
}
