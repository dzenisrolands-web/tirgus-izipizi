"use client";

import { useState, type FormEvent } from "react";
import type { ExecuteCommand, Locker, Snapshot } from "@/lib/partner-cabinet/contract";
import { PARTNER_BASE } from "@/lib/partner-cabinet/contract";
import { MAX_CENTS, money, parsePercent, percent, reservationQuote } from "./format";
import { Details, Empty, Feedback, statusLabel, useOperation } from "./ui";
import s from "./partner.module.css";

export type PublishedLocker = Locker & {
  active: true; forSale: true; openingBalanceVerified: true;
  shareTotalBps: number; minShareBps: number; availableBps: number; pricePerPercentCents: string;
};

export function isPublishedLocker(locker: Locker): locker is PublishedLocker {
  return locker.active === true && locker.forSale === true && locker.openingBalanceVerified === true && locker.status !== "closed"
    && typeof locker.shareTotalBps === "number" && Number.isSafeInteger(locker.shareTotalBps) && locker.shareTotalBps > 0 && locker.shareTotalBps <= 10000
    && typeof locker.minShareBps === "number" && Number.isSafeInteger(locker.minShareBps) && locker.minShareBps > 0 && locker.minShareBps <= 10000
    && typeof locker.availableBps === "number" && Number.isSafeInteger(locker.availableBps) && locker.availableBps >= 0 && locker.availableBps <= locker.shareTotalBps
    && typeof locker.pricePerPercentCents === "string" && /^\d+$/.test(locker.pricePerPercentCents) && BigInt(locker.pricePerPercentCents) <= MAX_CENTS;
}

export function reservationShareBps(value: string, locker: PublishedLocker): number {
  if (!isPublishedLocker(locker)) throw new Error("Publicētais piedāvājums vairs nav pieejams. Atsvaidziniet datus.");
  const bps = parsePercent(value);
  if (bps > locker.availableBps) throw new Error("Pieprasītā daļa pārsniedz pārbaudīto brīvo atlikumu.");
  if (bps !== locker.availableBps && (bps < locker.minShareBps || bps % locker.minShareBps !== 0)) {
    throw new Error(`Daļai jāatbilst minimumam un solim ${percent(locker.minShareBps)}. Izņēmums ir viss atlikums.`);
  }
  return bps;
}

function ReservationForm({ locker, snapshot, execute }: { locker: PublishedLocker; snapshot: Snapshot; execute: ExecuteCommand }) {
  const [share, setShare] = useState("");
  const [note, setNote] = useState("");
  const operation = useOperation();
  const available = locker.availableBps;
  const allowed = snapshot.permissions.canReserve && snapshot.settings?.enabled === true
    && snapshot.settings.catalogEnabled && available > 0;
  let preview: ReturnType<typeof reservationQuote> | null = null;
  let shareError = "";
  if (share.trim()) {
    try {
      const bps = reservationShareBps(share, locker);
      if (snapshot.settings) preview = reservationQuote(locker.pricePerPercentCents, bps, snapshot.settings.vatBps);
    } catch (cause) { shareError = cause instanceof Error ? cause.message : "Pārbaudiet daļu."; }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void operation.run(async () => {
      if (!allowed) throw new Error("Rezervācija pašlaik nav pieejama.");
      const shareBps = reservationShareBps(share, locker);
      if (shareError) throw new Error(shareError);
      await execute({ action: "reservation.create", expectedRevision: 0, payload: { lockerId: locker.id, shareBps, note: note.trim() } });
    }, "Rezervācija reģistrēta. Tās aktuālo statusu un termiņu skatiet rezervāciju sadaļā.");
  }
  return <form className={s.form} onSubmit={submit} aria-busy={operation.pending}>
    <fieldset className={s.fieldset} disabled={operation.pending || !allowed}>
      <legend>Rezervēt daļu</legend>
      <label className={s.field}>Daļa, % *<input name="sharePercent" value={share} onChange={(event) => setShare(event.target.value)} inputMode="decimal" required maxLength={6} placeholder="Piemēram, 1,25" aria-invalid={Boolean(shareError)} /><small>Minimums un solis: {percent(locker.minShareBps)}. Precizitāte 0,01 %. Izņēmums minimumam un solim ir tikai viss atlikums.</small></label>
      {shareError && <p className={s.error} role="alert">{shareError}</p>}
      <label className={s.field}>Ziņa administratoram<textarea name="note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={3} /></label>
      {preview && <div aria-live="polite"><Details rows={[["Cena bez PVN", money(preview.net)], ["PVN", money(preview.vat)], ["Kopā ar PVN", <strong key="gross">{money(preview.gross)}</strong>]]} /><p className={s.muted}>Priekšaprēķins pēc publicētās cenas. Saistošās summas un termiņš tiek fiksēti serverī reģistrētajā rezervācijā.</p></div>}
    </fieldset>
    {!allowed && <p className={s.notice}>Rezervācija nav pieejama: nav tiesību, pārbaudīta brīva atlikuma vai katalogs ir apturēts. <a href={`${PARTNER_BASE}/profils`}>Pārbaudīt profilu</a>.</p>}
    <Feedback operation={operation} />
    <button className={s.button} type="submit" disabled={!allowed || operation.pending || !share || Boolean(shareError)}>{operation.pending ? "Reģistrē…" : "Rezervēt"}</button>
  </form>;
}

export function CatalogView({ snapshot, execute, photoUrl }: { snapshot: Snapshot; execute: ExecuteCommand; photoUrl: (path: string | null) => string | null }) {
  const published = snapshot.lockers.filter(isPublishedLocker);
  if (!snapshot.settings?.enabled || !snapshot.settings.catalogEnabled) return <><h2>Daļu katalogs</h2><Empty>Daļu pārdošanas katalogs pašlaik nav aktivizēts. Neapstiprināti atlikumi netiek piedāvāti.</Empty></>;
  return <>
    <h2>Pieejamās daļas</h2>
    <p className={s.intro}>Tikai publicēti pakomāti ar pārbaudītu sākuma atlikumu. Rezervācija nav apmaksa un vēl nerada īpašumtiesības uz daļu.</p>
    <p className={s.notice}>Ieņēmumi un atpelnīšanās nav garantēti. Daļa attiecas uz līgumā noteiktajiem neto ieņēmumiem un termiņu, nevis garantētu peļņu.</p>
    {published.length === 0 ? <Empty>Pašlaik nav publicētu piedāvājumu ar saskaņotu atlikumu.</Empty> : <div className={s.grid}>{published.map((locker) => {
      const image = photoUrl(locker.photoPath);
      return <article key={locker.id} className={s.card}>
        {/* A signed storage URL is resolved by the parent, never derived here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {image && <img className={s.image} src={image} alt={locker.name} loading="lazy" />}
        <h3>{locker.name}</h3><span className={s.badge}>{statusLabel[locker.status] ?? locker.status}</span>
        <p className={s.muted}>{[locker.city, locker.address].filter(Boolean).join(", ")}</p>
        {locker.description && <p>{locker.description}</p>}
        <Details rows={[
          ["Cena par 1 % bez PVN", money(locker.pricePerPercentCents)],
          ["Pieejams", percent(locker.availableBps)],
          ["Minimums un solis", percent(locker.minShareBps)],
          ["PVN likme", percent(snapshot.settings!.vatBps)],
          ["Rezervācijas termiņš", `${snapshot.settings!.holdDays} dienas; precīzs datums rezervācijā`],
        ]} />
        <ReservationForm locker={locker} snapshot={snapshot} execute={execute} />
      </article>;
    })}</div>}
  </>;
}
