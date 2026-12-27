"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { Snapshot } from "@/lib/partner-cabinet/contract";
import { calculateScenarios, type ScenarioMode, type ScenarioResult } from "@/lib/partner-cabinet/scenarios";
import { date, money } from "./format";
import { Details, FinancialGate, useClock } from "./ui";
import s from "./partner.module.css";

const labels: Record<ScenarioMode, string> = {
  current: "Ja paliek kā tagad",
  maximum: "Maksimāli iespējamais",
  plan: "Administratora plāns",
};

function ScenarioCard({ result, snapshot }: { result: ScenarioResult; snapshot: Snapshot }) {
  return <article className={`${s.card} ${s.form}`}>
    <div><h3>{labels[result.mode]}</h3><span className={s.badge}>{result.available ? result.provisional ? "Provizorisks scenārijs" : "Aprēķināms scenārijs" : "Nepilnīgs aprēķina pamats"}</span></div>
    <Details rows={[
      ["Kopējais ieguldījums bez PVN", money(result.totalInvestmentCents)],
      ["Faktiskie neto ieņēmumi līdz datumam", money(result.actualNetCents)],
      ...(result.actualNetCents === null && result.knownActualNetCents !== null
        ? [["Zināmā faktiskā daļa (nepilna)", money(result.knownActualNetCents)] as [string, string]] : []),
      ["Atlikušā termiņa neto prognoze", money(result.remainingForecastCents)],
      ["Faktiskie + prognozētie neto ieņēmumi", money(result.totalNetCents)],
      ["Ieguldījuma sasniegšana līgumu termiņā", result.paybackDate
        ? `${result.paybackIsForecast ? "Scenārijā: " : result.paybackDateIsUpperBound ? "Faktiskajos datos ne vēlāk kā " : ""}${date(result.paybackDate)}`
        : "Nav nosakāma / netiek sasniegta"],
    ]} />
    {result.paybackDateIsUpperBound && <p className={s.muted}>Vēsturiskais datums ir mēneša datu pierādītā augšējā robeža, nevis precīzs dienas ieņēmumu aprēķins.</p>}
    <p className={s.muted}>{result.mode === "current"
      ? "Pamats: pēdējo līdz trim pieejamo mēnešu neto ieņēmumu vidējais pēc nepilno mēnešu normalizēšanas uz attiecīgā mēneša kalendāra dienām."
      : result.mode === "maximum"
        ? "Pamats: tikai administratora apstiprinātā maksimālā mēneša ieņēmumu summa. Tas ir teorētisks scenārijs, nevis solījums sasniegt šo apjomu."
        : "Pamats: apstiprinātie plāna sūtījumi dienā × 30,4 × vidējie neto ieņēmumi, plānotās paletes, citi ieņēmumi un aktīvās papildu vietas."}</p>
    {result.warnings.length > 0 && <div className={s.notice}><strong>Aprēķina ierobežojumi</strong><ul>{result.warnings.slice(0, 100).map((entry, index) => <li key={`${entry.code}:${entry.lockerId ?? ""}:${entry.month ?? ""}:${index}`}>
      {entry.lockerId && <>{snapshot.lockers.find((locker) => locker.id === entry.lockerId)?.name ?? "Pakomāts"} · </>}
      {entry.month && <>{entry.month} · </>}{entry.message}
    </li>)}</ul>{result.warnings.length > 100 && <p>Vēl {result.warnings.length - 100} ierobežojumi. Pārbaudiet datu pilnīgumu pie administratora.</p>}</div>}
    {result.basis.length > 0 && <details><summary>Izmantotie avoti un mēneši</summary>{result.basis.map((basis) => <div key={basis.lockerId}>
      <p><strong>{snapshot.lockers.find((locker) => locker.id === basis.lockerId)?.name ?? "Pakomāts"}</strong>: {money(basis.normalizedMonthlyCents)} / mēnesī {basis.available ? "(aprēķina bāze)" : "(bāze nav pieejama)"}</p>
      {basis.observed.length > 0 && <ul>{basis.observed.map((row) => <li key={row.month}>{row.month}: dati līdz {date(row.dataUntil)}, {row.observedDays}/{row.monthDays} dienas{row.incomplete ? ", nepilns mēnesis" : ""}.</li>)}</ul>}
    </div>)}</details>}
    {result.projections.length > 0 && <details><summary>Atlikušā termiņa sadalījums pa mēnešiem</summary><div className={s.tableWrap} tabIndex={0} role="region" aria-label={`${labels[result.mode]} prognozes mēneši`}><table className={s.table}><caption>Tikai dienas pēc {date(result.cutoff)} un katras daļas līguma termiņā</caption><thead><tr><th scope="col">Mēnesis</th><th scope="col">Pakomāts</th><th scope="col">Partnera neto prognoze</th></tr></thead><tbody>{result.projections.map((row) => <tr key={`${row.lockerId}:${row.month}`}><td>{row.month}</td><td>{snapshot.lockers.find((locker) => locker.id === row.lockerId)?.name ?? "Pakomāts"}</td><td>{money(row.amountCents)}</td></tr>)}</tbody></table></div></details>}
  </article>;
}

export function ScenarioPanel({ snapshot }: { snapshot: Snapshot }) {
  const now = useClock();
  const today = new Date(now).toISOString().slice(0, 10);
  const [cutoff, setCutoff] = useState(today);
  const [draftCutoff, setDraftCutoff] = useState(today);
  const [partnerId, setPartnerId] = useState("");
  const admin = snapshot.scope === "admin" && snapshot.permissions.canAdminister;
  const results = useMemo(() => calculateScenarios(snapshot, cutoff, { today, ...(admin ? { partnerId } : {}) }), [snapshot, cutoff, today, admin, partnerId]);
  if (!snapshot.permissions.canReadFinancials) return <section className={s.root}><h2>Ieņēmumu scenāriji</h2><FinancialGate /></section>;
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCutoff(draftCutoff);
  }
  return <section className={s.root} aria-labelledby="partner-scenarios">
    <h2 id="partner-scenarios">Ieņēmumu scenāriji</h2>
    <p className={s.notice}>Šie ir nosacīti scenāriji, ne garantēta peļņa vai ieguldījuma atpelnīšanās solījums. Trūkstoši dati nav 0 €. Prognoze neietver dienas pēc katras līguma daļas beigām.</p>
    <form className={`${s.panel} ${s.form}`} onSubmit={apply}>
      <div className={s.fields}><label className={s.field}>Dati līdz datumam *<input type="date" name="scenarioCutoff" min="1900-01-01" max={today} value={draftCutoff} onChange={(event) => setDraftCutoff(event.target.value)} required /><small>Nākotnes dati netiek izmantoti. Mēneša ierakstu ar aktualitāti pēc šī datuma aprēķinā neiekļauj.</small></label>
        {admin && <label className={s.field}>Partneris<select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} required><option value="">Izvēlieties partneri</option>{snapshot.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.companyName || profile.fullName || profile.email}</option>)}</select></label>}
      </div>
      <div className={s.actions}><button className={s.button} type="submit">Pārrēķināt scenārijus</button><span className={s.muted}>Izmantotais datums: {date(cutoff)}</span></div>
    </form>
    <p className={s.muted}>Faktiskie ieņēmumi nāk tikai no atļautajiem uzskaites rezultātiem. Prognozē tikai atlikušās dienas pēc izvēlētā datuma; nepilnu mēnešu segumu nedublē. Daļu iegādes datumi un termiņi tiek ievēroti atsevišķi, un katram pakomātam mēnesī noapaļo tikai kopējo partnera daļu. Atpelnīšanās slieksnis scenārijā nav bankas izmaksas datums.</p>
    <div className={s.grid}>{results.map((result) => <ScenarioCard key={result.mode} result={result} snapshot={snapshot} />)}</div>
  </section>;
}
