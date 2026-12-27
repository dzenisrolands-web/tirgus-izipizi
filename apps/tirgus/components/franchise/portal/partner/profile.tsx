"use client";

import { useState, type FormEvent } from "react";
import { bankFromIban } from "@/components/seller-legal-section";
import type { ExecuteCommand, Profile, Snapshot } from "@/lib/partner-cabinet/contract";
import { date } from "./format";
import { Details, Feedback, statusLabel, useOperation } from "./ui";
import { useFranchiseSource } from "../../shared";
import s from "./partner.module.css";

function validateIban(value: string) {
  if (!value) return;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value) || (value.startsWith("LV") && !/^LV\d{2}[A-Z]{4}\d{13}$/.test(value))) {
    throw new Error("Ievadiet derīgu IBAN. Latvijas IBAN jābūt tieši 21 rakstzīmei.");
  }
  const moved = value.slice(4) + value.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  if (BigInt(digits) % BigInt(97) !== BigInt(1)) throw new Error("IBAN kontrolsumma nav derīga.");
}

function ProfileEditor({ profile, snapshot, execute }: { profile: Profile | null; snapshot: Snapshot; execute: ExecuteCommand }) {
  const source = useFranchiseSource();
  const [fullName, setFullName] = useState(profile?.fullName ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [city, setCity] = useState(profile?.city ?? "");
  const [partnerType, setPartnerType] = useState<"person" | "company">(profile?.partnerType ?? "person");
  const [companyName, setCompanyName] = useState(profile?.companyName ?? "");
  const [companyRegNo, setCompanyRegNo] = useState(profile?.companyRegNo ?? "");
  const [address, setAddress] = useState(profile?.address ?? "");
  const [vatPayer, setVatPayer] = useState(profile?.vatPayer ?? false);
  const [vatNo, setVatNo] = useState(profile?.vatNo ?? "");
  const [iban, setIban] = useState(profile?.ibanRedacted ? "" : profile?.iban ?? "");
  const [consent, setConsent] = useState(false);
  const operation = useOperation();
  const bankChanged = !profile?.ibanRedacted && iban.replace(/\s/g, "").toUpperCase() !== (profile?.iban ?? "");
  const bankVerified = profile != null && profile.bankRevision > 0 && profile.bankVerifiedRevision === profile.bankRevision;
  const unavailable = !snapshot.permissions.canEditProfile;
  const identityChanged = profile != null && (fullName.trim() !== profile.fullName || partnerType !== profile.partnerType
    || companyName.trim() !== profile.companyName || companyRegNo.trim() !== profile.companyRegNo);
  const cleanIban = iban.replace(/\s/g, "").toUpperCase();
  let bankHint: ReturnType<typeof bankFromIban> = null;
  if (!profile?.ibanRedacted && /^LV\d{2}(HABA|UNLA|PARX)\d{13}$/.test(cleanIban)) {
    try { validateIban(cleanIban); bankHint = bankFromIban(cleanIban); } catch { /* An incomplete or invalid IBAN is not a verified bank hint. */ }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void operation.run(async () => {
      if (unavailable) throw new Error("Profila rediģēšana nav atļauta.");
      if (!consent) throw new Error("Pirms saglabāšanas nepieciešama piekrišana datu apstrādei.");
      if (!fullName.trim() || !phone.trim() || !city.trim()) throw new Error("Norādiet kontaktpersonu, tālruni un pilsētu.");
      if (fullName.trim().length > 120) throw new Error("Kontaktpersonas vārds nedrīkst pārsniegt 120 rakstzīmes.");
      if (partnerType === "company" && (!companyName.trim() || !companyRegNo.trim() || !address.trim())) throw new Error("Norādiet uzņēmuma nosaukumu, reģistrācijas numuru un juridisko adresi.");
      if (vatPayer && !vatNo.trim()) throw new Error("Norādiet PVN maksātāja numuru.");
      const normalizedIban = iban.replace(/\s/g, "").toUpperCase();
      if (!profile?.ibanRedacted) validateIban(normalizedIban);
      const payload: Record<string, unknown> = {
        fullName: fullName.trim(), phone: phone.trim(), city: city.trim(), partnerType,
        companyName: companyName.trim(), companyRegNo: companyRegNo.trim(), address: address.trim(),
        vatPayer, vatNo: vatNo.trim(), consent, ...(source === "tirgus" ? { source } : {}),
      };
      if (!profile?.ibanRedacted) payload.iban = normalizedIban;
      await execute({ action: "profile.save", expectedRevision: profile?.revision ?? 0, payload });
    }, "Profils saglabāts. Ja mainīti bankas dati, nepieciešama atkārtota pārbaude.");
  }

  return <div className={s.form}>
    {profile && <section className={s.panel} aria-labelledby="profile-status">
      <h3 id="profile-status">Profila pārskatīšana</h3>
      <Details rows={[
        ["Statuss", statusLabel[profile.status] ?? profile.status],
        ["Identitāte", profile.idVerified ? "Pārbaudīta" : "Nav pārbaudīta"],
        ["Konfidencialitātes vienošanās", profile.ndaSignedOn ? date(profile.ndaSignedOn) : "Nav reģistrēta"],
        ["Bankas dati", bankVerified ? "Pārbaudīti aktuālajai konta versijai" : "Nepieciešama pārbaude"],
        ["Bankas datu maiņa", date(profile.bankChangedAt)],
        ["Profila versija", profile.revision],
      ]} />
    </section>}
    <p className={s.notice}>Kontaktpersonas vārda vai juridiskās personas datu maiņai nepieciešama atkārtota identitātes un konfidencialitātes vienošanās (NDA) pārbaude. Ar finanšu uzskaiti jau sasaistīto juridisko identitāti šajā profilā nevar patvaļīgi pārcelt uz citu personu vai uzņēmumu; šādas izmaiņas jāsaskaņo ar administratoru.</p>
    {identityChanged && <p className={s.notice} role="status">Ir mainīti identitātes dati. Saglabājot pieļaujamās izmaiņas, nepieciešama atkārtota ID/NDA pārbaude; finanšu piekļuve var tikt apturēta līdz pārbaudes pabeigšanai.</p>}
    {unavailable && <p className={s.notice}>Profila izmaiņas pašlaik nav atļautas.</p>}
    <form className={`${s.panel} ${s.form}`} onSubmit={submit} aria-busy={operation.pending}>
      <fieldset className={s.fieldset} disabled={operation.pending || unavailable}>
        <legend>Kontaktinformācija un juridiskie dati</legend>
        <div className={s.fields}>
          <label className={s.field}>Kontaktpersona *<input name="fullName" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={120} /></label>
          <label className={s.field}>Konta e-pasts<input name="email" type="email" autoComplete="email" value={profile?.email ?? ""} readOnly /><small>E-pasts ir piesaistīts verificētajam kontam; šeit to mainīt nevar.</small></label>
          <label className={s.field}>Tālrunis *<input name="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required maxLength={40} /></label>
          <label className={s.field}>Pilsēta *<input name="city" autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} required maxLength={120} /></label>
          <label className={s.field}>Partnera veids *<select name="partnerType" value={partnerType} onChange={(e) => setPartnerType(e.target.value as "person" | "company")}><option value="person">Privātpersona</option><option value="company">Uzņēmums</option></select></label>
          <label className={s.field}>{partnerType === "company" ? "Juridiskā adrese *" : "Adrese"}<input name="address" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} required={partnerType === "company"} maxLength={300} /></label>
          <label className={s.field}>Uzņēmuma nosaukums{partnerType === "company" ? " *" : ""}<input name="companyName" autoComplete="organization" value={companyName} onChange={(e) => setCompanyName(e.target.value)} required={partnerType === "company"} maxLength={200} /></label>
          <label className={s.field}>Reģistrācijas numurs{partnerType === "company" ? " *" : ""}<input name="companyRegNo" value={companyRegNo} onChange={(e) => setCompanyRegNo(e.target.value)} required={partnerType === "company"} maxLength={40} /></label>
        </div>
        <label className={s.check}><input name="vatPayer" type="checkbox" checked={vatPayer} onChange={(e) => setVatPayer(e.target.checked)} />Esmu PVN maksātājs</label>
        <label className={s.field}>PVN maksātāja numurs{vatPayer ? " *" : ""}<input name="vatNo" value={vatNo} onChange={(e) => setVatNo(e.target.value)} required={vatPayer} maxLength={40} /></label>
        <h3>Bankas konts izmaksām</h3>
        {profile?.ibanRedacted
          ? <p className={s.notice}>Konts: {profile.maskedIban ?? "Dati aizsargāti"}. Pilnais IBAN šajā atbildē nav pieejams un netiks nosūtīts vai mainīts. Konta maiņai nepieciešama pilna profila piekļuve.</p>
          : <label className={s.field}>IBAN<input name="iban" autoComplete="off" value={iban} onChange={(e) => setIban(e.target.value)} maxLength={42} spellCheck={false} /><small>Latvijas IBAN ir 21 rakstzīme, nevis 21 cipars. Konta maiņa anulē iepriekšējo bankas pārbaudi. Bankas rekvizītus pārbauda administrators.</small></label>}
        {!profile?.ibanRedacted && <><div className={s.fields}>
          <label className={s.field}>Bankas nosaukums (automātiska norāde)<input name="bankNameHint" value={bankHint?.name ?? ""} readOnly placeholder="Nav automātiski noteikts" /></label>
          <label className={s.field}>SWIFT (automātiska norāde)<input name="bankSwiftHint" value={bankHint?.swift ?? ""} readOnly placeholder="Nav automātiski noteikts" /></label>
        </div><p className={s.muted}>Norādes pieejamas tikai atpazītiem HABA, UNLA un PARX banku kodiem derīgā Latvijas IBAN. Citiem vai vēsturiskiem kodiem banka netiek minēta. Automātiska norāde nav konta īpašnieka vai rekvizītu pārbaude — administratora apstiprinājums vienmēr ir nepieciešams.</p></>}
        {bankChanged && <p className={s.notice}>Pēc šīs konta maiņas būs vajadzīga atkārtota bankas konta pārbaude. Iepriekš fiksētie izmaksu dokumenti netiks mainīti.</p>}
        <label className={s.check}><input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />Piekrītu šo datu apstrādei partnerības, rezervāciju un izmaksu administrēšanai. *</label>
      </fieldset>
      <Feedback operation={operation} />
      <div className={s.actions}><button className={s.button} type="submit" disabled={operation.pending || unavailable || !consent}>{operation.pending ? "Saglabā…" : "Saglabāt profilu"}</button></div>
    </form>
  </div>;
}

export function ProfileView({ snapshot, execute }: { snapshot: Snapshot; execute: ExecuteCommand }) {
  return <><h2>Partnera profils</h2><p className={s.intro}>Uzturiet aktuālus kontaktus, juridiskos un izmaksu rekvizītus. Pārskatīšanas statusu un identitātes pārbaudi maina tikai administrators.</p><ProfileEditor key={`${snapshot.profile?.id ?? "new-profile"}:${snapshot.profile?.revision ?? 0}`} profile={snapshot.profile} snapshot={snapshot} execute={execute} /></>;
}
