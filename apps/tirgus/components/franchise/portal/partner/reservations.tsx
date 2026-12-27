"use client";

import { useState } from "react";
import type { ExecuteCommand, Reservation, Snapshot } from "@/lib/partner-cabinet/contract";
import { PARTNER_BASE } from "@/lib/partner-cabinet/contract";
import { date, money, percent } from "./format";
import { Details, Empty, Feedback, FinancialGate, statusLabel, useClock, useOperation } from "./ui";
import s from "./partner.module.css";

function ReservationDetails({ row, snapshot, execute }: { row: Reservation; snapshot: Snapshot; execute: ExecuteCommand }) {
  const operation = useOperation();
  const now = useClock();
  const [confirmed, setConfirmed] = useState(false);
  const owns = snapshot.profile?.id === row.partnerId;
  const canCancel = owns && row.status === "reserved" && row.receivedCents === "0"
    && snapshot.profile?.status !== "suspended" && snapshot.profile?.status !== "rejected";
  const expired = Boolean(row.expiresAt && new Date(row.expiresAt).getTime() <= now);
  const privateAccess = snapshot.permissions.canReadFinancials;
  const payments = snapshot.payments.filter((payment) => payment.reservationId === row.id);
  return <article className={`${s.panel} ${s.form}`}>
    <div><h3>Rezervācija {row.number}</h3><span className={s.badge}>{statusLabel[row.status] ?? row.status}</span></div>
    <Details rows={[
      ["Pakomāts", snapshot.lockers.find((locker) => locker.id === row.lockerId)?.name ?? "Pakomāta nosaukums nav atgriezts"],
      ["Daļa", percent(row.shareBps)], ["Rezervācijas termiņš", date(row.expiresAt)], ["Ieraksta versija", row.revision],
    ]} />
    {expired && ["reserved", "contract", "invoiced"].includes(row.status) && <p className={s.notice}>Norādītais termiņš ir pagājis. Pārlādējiet datus aktuālajam statusam; šis ieraksts neapliecina aktīvu turējumu.</p>}
    {row.note && <p><strong>Jūsu ziņa:</strong> {row.note}</p>}
    {row.cancelReason && <p><strong>Atcelšanas pamatojums:</strong> {row.cancelReason}</p>}
    {privateAccess ? <>
      <section aria-label="Rezervācijas summas"><h3>Summas</h3><Details rows={[
        ["Cena par 1 % bez PVN", money(row.pricePerPercentCents)], ["Summa bez PVN", money(row.netCents)],
        ["PVN likme", percent(row.vatBps)], ["PVN", money(row.vatCents)], ["Kopā ar PVN", money(row.grossCents)],
        ["Saņemts", money(row.receivedCents)],
        ["Atlikusī apmaksa", money((BigInt(row.grossCents) - BigInt(row.receivedCents)).toString())],
      ]} /></section>
      <div className={s.grid}>
        <section aria-label="Līguma dati"><h3>Līgums</h3><Details rows={[
          ["Līguma numurs", row.contractNo || "Vēl nav reģistrēts"], ["Līguma datums", date(row.contractOn)],
          ["Spēkā no", date(row.startOn)], ["Spēkā līdz", date(row.endOn)],
          ["Daļas uzskaites ieraksts", row.shareId ? "Reģistrēts" : "Vēl nav reģistrēts"],
        ]} /></section>
        <section aria-label="Rēķina dati"><h3>Ārējais rēķins</h3><Details rows={[
          ["Rēķina numurs", row.invoiceNo || "Vēl nav reģistrēts"], ["Rēķina datums", date(row.invoiceOn)],
          ["Apmaksāt līdz", date(row.dueOn)], ["Pilnas apmaksas datums", date(row.paidOn)],
        ]} /></section>
      </div>
      <section><h3>Reģistrētie bankas maksājumi</h3>
        {payments.length === 0 ? <Empty>Šai rezervācijai nav atgrieztu bankas maksājumu. Rēķina statuss pats par sevi nav maksājuma apliecinājums.</Empty>
          : <div className={s.tableWrap} tabIndex={0} role="region" aria-label="Rezervācijas maksājumi"><table className={s.table}><caption>Maksājumi un korekcijas</caption><thead><tr><th scope="col">Datums</th><th scope="col">Summa ar PVN</th><th scope="col">Bankas atsauce</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{date(payment.paidOn)}</td><td>{money(payment.amountCents)}</td><td>{payment.reference || "Nav norādīta"}</td></tr>)}</tbody></table></div>}
      </section>
      <p className={s.muted}>Sistēma reģistrē ārējos līgumus, rēķinus un saņemtos maksājumus; šeit netiek veikts bankas pārskaitījums. Faila lejupielāde nav pieejama bez īsta dokumenta.</p>
    </> : <FinancialGate />}
    {canCancel && <form className={s.form} onSubmit={(event) => {
      event.preventDefault();
      void operation.run(async () => {
        if (!confirmed || !canCancel) throw new Error("Apstipriniet savas aktīvās rezervācijas atcelšanu.");
        await execute({ action: "reservation.cancel", expectedRevision: row.revision, payload: { id: row.id } });
      }, "Rezervācija atcelta.");
    }} aria-busy={operation.pending}>
      <label className={s.check}><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={operation.pending} required />Apstiprinu šīs rezervācijas atcelšanu un turējuma atbrīvošanu.</label>
      <div className={s.actions}><button className={`${s.button} ${s.danger}`} type="submit" disabled={operation.pending || !confirmed}>{operation.pending ? "Atceļ…" : "Atcelt savu rezervāciju"}</button></div>
    </form>}
    {row.status !== "reserved" && !["cancelled", "expired", "paid"].includes(row.status) && <p className={s.muted}>Pēc līguma vai rēķina reģistrēšanas atcelšanu apstrādā administrators.</p>}
    <Feedback operation={operation} />
  </article>;
}

export function ReservationsView({ snapshot, execute, entityId }: { snapshot: Snapshot; execute: ExecuteCommand; entityId?: string }) {
  const own = snapshot.profile ? snapshot.reservations.filter((row) => row.partnerId === snapshot.profile!.id) : [];
  const selected = entityId ? own.find((row) => row.id === entityId) : null;
  if (entityId) return <><h2>Rezervācijas informācija</h2><p><a href={`${PARTNER_BASE}/rezervacijas`}>← Visas manas rezervācijas</a></p>{selected ? <ReservationDetails key={selected.id} row={selected} snapshot={snapshot} execute={execute} /> : <Empty>Rezervācija nav atrasta vai nav pieejama šim kontam.</Empty>}</>;
  return <>
    <h2>Manas rezervācijas</h2><p className={s.intro}>Sekojiet sava turējuma termiņam, līgumam, ārējam rēķinam un reģistrētajiem bankas maksājumiem.</p>
    <p><a href={`${PARTNER_BASE}/dalas`}>Atvērt daļu katalogu</a></p>
    {own.length === 0 ? <Empty>Šim kontam nav atgrieztu rezervāciju.</Empty> : <div className={s.tableWrap} tabIndex={0} role="region" aria-label="Manas rezervācijas"><table className={s.table}><caption>Rezervāciju uzskaite</caption><thead><tr><th scope="col">Numurs</th><th scope="col">Pakomāts</th><th scope="col">Daļa</th><th scope="col">Statuss</th><th scope="col">Termiņš</th>{snapshot.permissions.canReadFinancials && <th scope="col">Ar PVN / saņemts</th>}</tr></thead><tbody>{own.map((row) => <tr key={row.id}>
      <td><a href={`${PARTNER_BASE}/rezervacijas/${encodeURIComponent(row.id)}`}>{row.number}</a></td>
      <td>{snapshot.lockers.find((locker) => locker.id === row.lockerId)?.name ?? "Nosaukums nav atgriezts"}</td>
      <td>{percent(row.shareBps)}</td><td>{statusLabel[row.status] ?? row.status}</td><td>{date(row.expiresAt)}</td>
      {snapshot.permissions.canReadFinancials && <td>{money(row.grossCents)} / {money(row.receivedCents)}</td>}
    </tr>)}</tbody></table></div>}
  </>;
}
