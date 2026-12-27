"use client";

import type { Earning, Payout, Snapshot } from "@/lib/partner-cabinet/contract";
import { PARTNER_BASE } from "@/lib/partner-cabinet/contract";
import { date, money, percent } from "./format";
import { Details, Empty, Feedback, FinancialGate, statusLabel, useClock, useOperation } from "./ui";
import s from "./partner.module.css";

function sum(values: string[]): string | null {
  return values.length ? values.reduce((total, value) => total + BigInt(value), BigInt(0)).toString() : null;
}

function lockerName(snapshot: Snapshot, id: string) {
  return snapshot.lockers.find((locker) => locker.id === id)?.name ?? "Pakomāta nosaukums nav atgriezts";
}

function earningsGaps(snapshot: Snapshot, earnings: Earning[], now: number) {
  const profileId = snapshot.profile?.id;
  const expected = new Set<string>();
  const today = new Date(now).toISOString().slice(0, 10);
  for (const share of snapshot.shares.filter((row) => row.partnerId === profileId)) {
    const until = share.endOn < today ? share.endOn : today;
    const cursor = new Date(`${share.startOn.slice(0, 7)}-01T12:00:00Z`);
    const stop = until.slice(0, 7);
    // Bounds malformed remote dates without turning missing financial rows into zeroes.
    for (let count = 0; !Number.isNaN(cursor.getTime()) && count < 1200; count += 1) {
      const month = cursor.toISOString().slice(0, 7);
      if (month > stop) break;
      expected.add(`${share.lockerId}|${month}`);
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  for (const earning of earnings) expected.delete(`${earning.lockerId}|${earning.month}`);
  return Array.from(expected).sort();
}

export function OverviewView({ snapshot }: { snapshot: Snapshot }) {
  const now = useClock();
  if (!snapshot.permissions.canReadFinancials) return <><h2>Partnera pārskats</h2><FinancialGate /><p><a href={`${PARTNER_BASE}/profils`}>Atvērt profilu</a> · <a href={`${PARTNER_BASE}/rezervacijas`}>Manas rezervācijas</a></p></>;
  const profileId = snapshot.profile?.id;
  const shares = snapshot.shares.filter((row) => row.partnerId === profileId);
  const earnings = snapshot.earnings.filter((row) => row.partnerId === profileId).slice().sort((a, b) => b.month.localeCompare(a.month) || a.lockerId.localeCompare(b.lockerId));
  const payouts = snapshot.payouts.filter((row) => row.partnerId === profileId);
  const gaps = earningsGaps(snapshot, earnings, now);
  const incomplete = earnings.filter((row) => !row.complete);
  return <>
    <h2>Mans partnerības pārskats</h2>
    <p className={s.intro}>Faktiski reģistrētās daļas un mēneša ieņēmumi. Katra iegādes daļa saglabā savu līgumu, cenu un spēkā esamības periodu.</p>
    <div className={s.notice}>Ieņēmumi un ieguldījuma atpelnīšanās nav garantēti. Vēsturiskie rezultāti nav nākotnes peļņas solījums. Trūkstoši dati nav 0 €.</div>
    <div className={s.metrics}>
      <div className={s.metric}><span>Atgrieztās līgumu daļas</span><strong>{shares.length}</strong></div>
      <div className={s.metric}><span>Ieguldījums atgrieztajās daļās, bez PVN</span><strong>{money(sum(shares.map((row) => row.investmentCents)))}</strong></div>
      <div className={s.metric}><span>Atgrieztie mēneša ieņēmumi partnerim, bez PVN</span><strong>{money(sum(earnings.map((row) => row.partnerRevenueCents)))}</strong></div>
      <div className={s.metric}><span>Apstiprinātās, vēl neizmaksātās saistības, ar PVN</span><strong>{money(sum(payouts.filter((row) => row.status === "approved").map((row) => row.grossCents)))}</strong></div>
    </div>
    <p className={s.muted}>Kopsummas aptver tikai šajā atbildē atgrieztos ierakstus. Mēneša ieņēmumi var ietvert jau izmaksātus periodus un nepilnus mēnešus; tie nav neizmaksātā atlikuma aprēķins. Saistības pa periodiem skatiet <a href={`${PARTNER_BASE}/izmaksas`}>izmaksās</a>.</p>
    <section className={s.panel} aria-labelledby="completeness"><h3 id="completeness">Datu pilnīgums</h3>
      {earnings.length === 0 && <p className={s.notice}>Nav atgrieztu mēneša rezultātu. Faktiskos ieņēmumus nevar uzskatīt par nulli.</p>}
      {incomplete.length > 0 && <p className={s.notice}>{incomplete.length} mēneša/pakomāta rezultātu ieraksti vēl nav pilnīgi. Datu aktualitāte norādīta katrā rindā.</p>}
      {gaps.length > 0 && <><p className={s.notice}>{gaps.length} līguma darbības mēneša/pakomāta kombinācijām nav atgrieztu ieņēmumu datu. Tas ietver arī iespējamu vēl nenoslēgtu tekošo mēnesi.</p><details><summary>Parādīt trūkstošos periodus</summary><ul>{gaps.map((key) => {
        const [lockerId, month] = key.split("|");
        return <li key={key}>{month} · {lockerName(snapshot, lockerId)}</li>;
      })}</ul></details></>}
      {earnings.length > 0 && incomplete.length === 0 && gaps.length === 0 && <p>Atgrieztie mēneša rezultāti ir atzīmēti kā pilnīgi; līgumu darbības mēnešos nav konstatētu atgriezto datu iztrūkumu.</p>}
      <p className={s.muted}>Aprēķinus nodrošina versēta uzskaite, ievērojot katras daļas spēkā esamības periodu. Šis skats neaprēķina jaunu peļņas solījumu.</p>
    </section>
    <section><h3>Manas līgumu daļas</h3>{shares.length === 0 ? <Empty>Nav atgrieztu daļu uzskaites ierakstu. Rezervācija nav īpašumtiesību apliecinājums.</Empty> : <div className={s.tableWrap} role="region" aria-label="Manas daļas" tabIndex={0}><table className={s.table}><caption>Katrs iegādes un līguma periods atsevišķi</caption><thead><tr><th scope="col">Pakomāts / līgums</th><th scope="col">Daļa no neto ieņēmumiem</th><th scope="col">Ieguldījums bez PVN</th><th scope="col">Spēkā no / līdz</th><th scope="col">Statuss</th></tr></thead><tbody>{shares.map((row) => <tr key={row.id}>
      <td>{lockerName(snapshot, row.lockerId)}<br /><span className={s.muted}>{row.contractNo || "Līguma numurs nav norādīts"}</span>{row.reservationId && <><br /><a href={`${PARTNER_BASE}/rezervacijas/${encodeURIComponent(row.reservationId)}`}>Rezervācija</a></>}</td>
      <td>{percent(row.shareBps)}</td><td>{money(row.investmentCents)}</td><td>{date(row.startOn)}<br />{date(row.endOn)}</td><td>{statusLabel[row.status] ?? row.status}</td>
    </tr>)}</tbody></table></div>}</section>
    <section><h3>Faktiskie mēneša rezultāti</h3>{earnings.length === 0 ? <Empty>Mēneša dati nav pieejami.</Empty> : <div className={s.tableWrap} role="region" aria-label="Mēneša ieņēmumi" tabIndex={0}><table className={s.table}><caption>Servera aprēķinātie rezultāti pa pakomātiem un mēnešiem</caption><thead><tr><th scope="col">Mēnesis / pakomāts</th><th scope="col">Dati līdz</th><th scope="col">Pilnīgums</th><th scope="col">Sūtījumi</th><th scope="col">Pakomāta neto ieņēmumi</th><th scope="col">Daļa</th><th scope="col">Partnerim bez PVN</th></tr></thead><tbody>{earnings.map((row) => <tr key={`${row.lockerId}:${row.month}`}>
      <td>{row.month}<br />{lockerName(snapshot, row.lockerId)}</td><td>{date(row.dataUntil)}</td><td><span className={s.badge}>{row.complete ? "Pilns mēnesis" : "Nepilni dati"}</span></td><td>{row.parcels}</td><td>{money(row.lockerRevenueCents)}</td><td>{percent(row.shareBps)}</td><td>{money(row.partnerRevenueCents)}</td>
    </tr>)}</tbody></table></div>}</section>
  </>;
}

function PayoutDetails({ row, snapshot }: { row: Payout; snapshot: Snapshot }) {
  const lines = snapshot.payoutLines.filter((line) => line.payoutId === row.id);
  return <article className={s.panel}>
    <h3>{date(row.periodStart)} – {date(row.periodEnd)}</h3>
    <p><span className={s.badge}>{statusLabel[row.kind] ?? row.kind}</span> <span className={s.badge}>{row.status === "paid" ? "Izmaksāts" : statusLabel[row.status] ?? row.status}</span></p>
    <Details rows={[
      ["Summa bez PVN", money(row.amountCents)], ["Fiksētā PVN likme", percent(row.vatBps)], ["PVN", money(row.vatCents)],
      ["Kopā ar PVN", <strong key="gross">{money(row.grossCents)}</strong>],
      ["Saņēmēja konta momentuzņēmums", row.maskedIban ?? "Nav fiksēts"],
      ["Bankas datu versija", row.bankRevision == null ? "Nav fiksēta" : row.bankRevision],
      ["Konta pārbaude", row.bankValid ? "Izmaksas ierakstā derīgs" : "Izmaksas ierakstā nav derīga pārbaude"],
      ["Izmaksas datums", date(row.paidOn)], ["Bankas atsauce", row.reference || "Nav norādīta"],
      ["Partnera rēķins / dokuments", row.partnerInvoiceNo || "Nav norādīts"], ["Ieraksta versija", row.revision],
    ]} />
    {row.status === "paid" ? <p className={s.notice}>Izmaksāts, nemaināms momentuzņēmums. Vēlāka profila, bankas vai mēneša datu maiņa šo dokumentu nepārrēķina; atšķirības uzrāda atsevišķā korekcijā.</p>
      : row.status === "approved" ? <p className={s.muted}>Apstiprināta saistība par šo periodu. Apstiprinājums vēl nav bankas pārskaitījuma apliecinājums.</p>
        : <p className={s.notice}>Sagatave nav apstiprināta izmaksa. Tā nav solījums par izmaksas summu vai datumu.</p>}
    {lines.length > 0 ? <div className={s.tableWrap} role="region" aria-label="Izmaksas sadalījums" tabIndex={0}><table className={s.table}><caption>Fiksētais sadalījums un datu versijas</caption><thead><tr><th scope="col">Pakomāts</th><th scope="col">Bez PVN</th><th scope="col">Avota versija</th></tr></thead><tbody>{lines.map((line) => <tr key={line.id}><td>{lockerName(snapshot, line.lockerId)}</td><td>{money(line.amountCents)}</td><td>{line.sourceRevision}</td></tr>)}</tbody></table></div> : <p className={s.muted}>Detalizētas izmaksas rindas nav atgrieztas; tās netiek aizstātas ar pieņēmumiem.</p>}
  </article>;
}

export function PayoutsView({ snapshot, onExport }: { snapshot: Snapshot; onExport: (report: string) => Promise<void> }) {
  const operation = useOperation();
  if (!snapshot.permissions.canReadFinancials) return <><h2>Izmaksas</h2><FinancialGate /></>;
  const own = snapshot.payouts.filter((row) => row.partnerId === snapshot.profile?.id).slice().sort((a, b) => b.periodStart.localeCompare(a.periodStart) || a.kind.localeCompare(b.kind));
  const approved = own.filter((row) => row.status === "approved");
  const drafts = own.filter((row) => row.status === "draft");
  const paid = own.filter((row) => row.status === "paid");
  return <>
    <h2>Izmaksas pa periodiem</h2><p className={s.intro}>Janvāra–jūnija perioda norēķini paredzēti jūlijā, jūlija–decembra — janvārī. Izmaksai nepieciešami noslēgta perioda pilni dati, apstiprinājums un pārbaudīts konts.</p>
    <div className={s.metrics}>
      <div className={s.metric}><span>Atgrieztās apstiprinātās saistības ar PVN ({approved.length})</span><strong>{money(sum(approved.map((row) => row.grossCents)))}</strong></div>
      <div className={s.metric}><span>Atgrieztās sagataves ar PVN ({drafts.length})</span><strong>{money(sum(drafts.map((row) => row.grossCents)))}</strong></div>
      <div className={s.metric}><span>Atgrieztie izmaksātie momentuzņēmumi ar PVN ({paid.length})</span><strong>{money(sum(paid.map((row) => row.grossCents)))}</strong></div>
    </div>
    <p className={s.notice}>Neapmaksāts agrāks periods saglabājas uzskaitē arī pēc vēlāka perioda izmaksas. Ja periods nav atgriezts, saistību summa nav zināma, nevis 0 €. Sagataves netiek pieskaitītas apstiprinātām saistībām.</p>
    <div className={s.actions}><button className={s.button} type="button" disabled={operation.pending || own.length === 0} onClick={() => void operation.run(async () => { await onExport("payouts"); }, "CSV eksports sagatavots.")}>{operation.pending ? "Sagatavo CSV…" : "Eksportēt izmaksu CSV"}</button></div>
    <Feedback operation={operation} />
    {own.length === 0 ? <Empty>Nav atgrieztu šī partnera izmaksu periodu. Tas neapliecina, ka nav uzkrātu saistību.</Empty> : <div className={s.form}>{own.map((row) => <PayoutDetails key={row.id} row={row} snapshot={snapshot} />)}</div>}
  </>;
}
