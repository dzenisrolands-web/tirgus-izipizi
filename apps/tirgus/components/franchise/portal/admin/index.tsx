"use client";

import { useId, useState, type ReactNode } from "react";
import type { AdminView, ExecuteCommand, Snapshot, UploadImage } from "@/lib/partner-cabinet/contract";
import { CommandForm, Panel, inputClass, messageOf, money, secondaryClass } from "./forms";

export type AdminViewsProps = {
  view: AdminView; snapshot: Snapshot; execute: ExecuteCommand;
  onExport: (report: string) => Promise<void>; onUpload: UploadImage;
  photoUrl: (path: string | null) => string | null; entityId?: string;
};
type Context = Pick<AdminViewsProps, "snapshot" | "execute" | "entityId">;
const statuses: Record<string, string> = { pending: "Gaida pārbaudi", approved: "Apstiprināts", rejected: "Noraidīts", suspended: "Apturēts", reserved: "Rezervēts", contract: "Līgums sagatavots", invoiced: "Rēķins reģistrēts", paid: "Apmaksāts", cancelled: "Atcelts", expired: "Beidzies", active: "Aktīvs", ended: "Noslēgts", draft: "Sagatave", planned: "Plānots", operating: "Darbojas", closed: "Slēgts", regular: "Pamataprēķins", adjustment: "Korekcija" };
const statusLabel = (value: string) => statuses[value] || value;
const bps = (value: number | null | undefined) => value == null ? "Nav datu" : `${(value / 100).toFixed(2).replace(".", ",")} %`;
const date = (value: string | null | undefined) => value || "Nav norādīts";
const partner = (snapshot: Snapshot, id: string) => {
  const row = snapshot.profiles.find(profile => profile.id === id);
  return row ? row.companyName || row.fullName || row.email : `Partneris ${id}`;
};
const locker = (snapshot: Snapshot, id: string) => snapshot.lockers.find(row => row.id === id)?.name || `Pakomāts ${id}`;
const sum = (rows: string[]) => rows.length ? rows.reduce((total, amount) => total + BigInt(amount), BigInt(0)).toString() : null;

function Empty({ children = "Šajā atlasē nav ierakstu." }: { children?: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">{children}</p>;
}
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid min-w-0 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">{rows.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-500">{label}</dt><dd className="mt-1 break-words font-medium text-slate-950">{value}</dd></div>)}</dl>;
}
function Disclosure({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return <details open={open || undefined} className="rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer text-sm font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">{title}</summary><div className="mt-4">{children}</div></details>;
}
function SelectRecord({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  const id = useId();
  return <div className="text-sm font-medium"><label htmlFor={id}>{label}</label><select id={id} className={inputClass} value={value} onChange={event => onChange(event.target.value)}><option value="">Izvēlies ierakstu…</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></div>;
}
function ExportButton({ report, onExport }: Pick<AdminViewsProps, "onExport"> & { report: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  return <div className="space-y-2"><button className={secondaryClass} disabled={pending} type="button" onClick={async () => {
    if (pending) return;
    setPending(true); setError(""); setStatus("");
    try { await onExport(report); setStatus("Eksporta pieprasījums izpildīts."); } catch (failure) { setError(messageOf(failure)); } finally { setPending(false); }
  }}>{pending ? "Sagatavo eksportu…" : "Eksportēt atlasi"}</button>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}{status && <p role="status" className="text-sm text-emerald-800">{status}</p>}</div>;
}

function Overview({ snapshot }: Context) {
  const activeReservations = snapshot.reservations.filter(row => ["reserved", "contract", "invoiced"].includes(row.status));
  const unpaid = snapshot.payouts.filter(row => row.status !== "paid");
  const cards: [string, ReactNode][] = [
    ["Partneri", snapshot.profiles.length], ["Gaida pārbaudi", snapshot.profiles.filter(row => row.status === "pending").length],
    ["Aktīvās rezervācijas", activeReservations.length], ["Aktīvās daļas", snapshot.shares.filter(row => row.status === "active").length],
    ["Reģistrēti bankas maksājumi", money(sum(snapshot.payments.map(row => row.amountCents)))],
    ["Neizmaksāto dokumentu kopsumma ar PVN", money(sum(unpaid.map(row => row.grossCents)))],
  ];
  return <>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cards.map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold text-slate-950">{value}</p></div>)}</div>
    <Panel title="Darba rinda" description="Kopsavilkums attiecas tikai uz servera atgriezto atlasi, nevis visu uzņēmuma apgrozījumu.">
      <Facts rows={[
        ["Nepārbaudīti sākuma atlikumi", snapshot.lockers.filter(row => !row.openingBalanceVerified).length],
        ["Bankas dati jāpārbauda", snapshot.profiles.filter(row => row.bankRevision > 0 && row.bankVerifiedRevision !== row.bankRevision).length],
        ["Nepilnīgi mēneša ieraksti", snapshot.months.filter(row => !row.complete).length],
        ["Izmaksu sagataves", snapshot.payouts.filter(row => row.status === "draft").length],
      ]} />
    </Panel>
    <Panel title="Pēdējās darbības">{snapshot.audit.length ? <ol className="space-y-3">{snapshot.audit.slice(0, 8).map(row => <li key={row.id} className="break-words border-b border-slate-100 pb-2 text-sm"><span className="text-slate-500">{row.at}</span> · <strong>{row.action}</strong> · {row.entityId || "Sistēma"}</li>)}</ol> : <Empty>Audita ierakstu nav.</Empty>}</Panel>
  </>;
}

function Partners({ snapshot, execute, entityId }: Context) {
  const [selected, setSelected] = useState(entityId || "");
  const row = snapshot.profiles.find(profile => profile.id === selected);
  return <>
    <Panel title="Partneru pārskatīšana" description="Partnera finanšu ID ir stabils. Manuāla pievienošana nesūta uzaicinājumu un neveido automātisku konta sasaisti.">
      <SelectRecord label="Partneris" value={selected} onChange={setSelected} options={snapshot.profiles.map(profile => [profile.id, `${profile.companyName || profile.fullName} · ${profile.email} · ${statusLabel(profile.status)} · ${profile.id.slice(0, 8)}`])} />
      {row ? <div className="mt-5 space-y-5" key={`${row.id}:${row.revision}`}>
        <Facts rows={[
          ["Partnera ID", row.id], ["Versija", row.revision], ["Kontaktpersona", row.fullName], ["E-pasts", row.email],
          ["Tālrunis", row.phone || "Nav norādīts"], ["Veids", row.partnerType === "company" ? "Uzņēmums" : "Privātpersona"],
          ["Uzņēmums / reģistrācijas Nr.", [row.companyName, row.companyRegNo].filter(Boolean).join(" · ") || "Nav norādīts"],
          ["Adrese / pilsēta", [row.address, row.city].filter(Boolean).join(", ") || "Nav norādīts"],
          ["PVN", row.vatPayer ? row.vatNo || "PVN maksātājs; numurs nav norādīts" : "Nav PVN maksātājs"],
          ["Pieteikums", row.applicationId || "Nav sasaistīta pieteikuma"],
          ["Statuss", statusLabel(row.status)], ["Identitāte", row.idVerified ? `Pārbaudīta · ${row.idMethod}` : "Nav pārbaudīta"],
          ["NDA datums", date(row.ndaSignedOn)],
        ]} />
        <Disclosure title="Pārbaudīt identitāti, NDA un statusu" open>
          <div className="mb-4 space-y-2 text-sm leading-6 text-slate-600">
            <p>Šeit vari precizēt partnera kontaktinformāciju, juridiskos un PVN datus, bankas rekvizītus, identitātes pārbaudi, NDA un statusu. Ar kontu sasaistītam partnerim e-pasts nav maināms. Finansiāli aktīva partnera juridisko identitāti nedrīkst pārrakstīt; nepieciešama atsevišķi pārskatīta juridiska izmaiņa.</p>
            <p>Tukšs IBAN lauks saglabā esošo kontu, arī ja šajā skatā tas ir maskēts. Mainīts IBAN atceļ iepriekšējo bankas pārbaudi; jauno bankas datu versiju apstiprini atsevišķajā pārbaudes formā.</p>
            <p>Pamatojums ir privāta finanšu audita piezīme. Publiskajā pieteikuma statusa plūsmā tiek izmantots vispārīgs statusa paziņojums, nevis šī iekšējā piezīme.</p>
          </div>
          <CommandForm key={`review-${row.id}:${row.revision}`} action="partner.review" title="Saglabāt pārskatīšanu" initial={{ ...row }} expectedRevision={row.revision} fixed={["id", ...(row.applicationId ? ["email"] : [])]} snapshot={snapshot} execute={execute} />
        </Disclosure>
        <Disclosure title="Bankas rekvizītu versijas pārbaude">
          <div className="mb-4"><Facts rows={[
            ["IBAN", row.ibanRedacted ? row.maskedIban || "Privātie bankas dati nav pieejami šajā skatā" : row.iban || row.maskedIban || "Nav norādīts"],
            ["Bankas versija", row.bankRevision], ["Pārbaudītā versija", row.bankVerifiedRevision ?? "Nav pārbaudīta"], ["Mainīts", date(row.bankChangedAt)],
          ]} /></div>
          <p className="mb-4 text-sm text-slate-600">Apstiprinājums attiecas tikai uz redzamo bankas datu versiju. Rekvizītu maiņa prasīs jaunu pārbaudi.</p>
          <CommandForm key={`bank-${row.id}:${row.revision}`} action="partner.bank.verify" title="Apstiprināt šo bankas versiju" initial={{ id: row.id, bankRevision: row.bankRevision }} fixed={["id", "bankRevision"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.bankRevision < 1 ? "Bankas rekvizīti vēl nav iesniegti." : row.bankVerifiedRevision === row.bankRevision ? "Šī bankas datu versija jau ir pārbaudīta." : undefined} />
        </Disclosure>
      </div> : <div className="mt-4"><Empty>Izvēlies partneri pārskatīšanai.</Empty></div>}
    </Panel>
    <Panel title="Pievienot esošu partneri manuāli" description="Ievadi tikai pārbaudītus ārpus sistēmas esoša partnera datus un pamatojumu.">
      <CommandForm action="partner.add" title="Pievienot partneri" expectedRevision={0} snapshot={snapshot} execute={execute} />
    </Panel>
  </>;
}

function Lockers({ snapshot, execute, entityId, onUpload, photoUrl }: Context & Pick<AdminViewsProps, "onUpload" | "photoUrl">) {
  const [selected, setSelected] = useState(entityId || "");
  const row = snapshot.lockers.find(item => item.id === selected);
  return <Panel title="Pakomātu konfigurācija" description="Pārdošana ir atļaujama tikai pēc sākuma atlikuma saskaņošanas. Plāna rādītāji nav faktiskie ieņēmumi.">
    <SelectRecord label="Rediģēt pakomātu vai izvēlēties tukšu lauku jaunam" value={selected} onChange={setSelected} options={snapshot.lockers.map(item => [item.id, `${item.name} · ${item.city} · ${statusLabel(item.status)}`])} />
    {selected && !row ? <div className="mt-4"><Empty>Atlasītais pakomāts nav pieejams šajā datu kopā.</Empty></div> : <div className="mt-5 space-y-5">
      {row && <Facts rows={[["Pakomāta ID", row.id], ["Versija", row.revision], ["Pieejamā daļa", row.openingBalanceVerified ? bps(row.availableBps) : "Sākuma atlikums nav pārbaudīts"], ["Publicēšana", row.forSale && row.active ? "Ieslēgta konfigurācijā" : "Izslēgta"]]} />}
      <CommandForm key={row ? `${row.id}:${row.revision}` : "new-locker"} action="locker.save" title={row ? "Saglabāt pakomātu" : "Izveidot pakomātu"} initial={row ? { ...row, extras: snapshot.extras.filter(extra => extra.lockerId === row.id) } : { extras: [] }} fixed={["id"]} expectedRevision={row?.revision ?? 0} snapshot={snapshot} execute={execute} onUpload={onUpload} photoUrl={photoUrl} />
    </div>}
  </Panel>;
}

function Reservations({ snapshot, execute, entityId }: Context) {
  const [selected, setSelected] = useState(entityId || "");
  const row = snapshot.reservations.find(item => item.id === selected);
  const terminal = row && ["paid", "cancelled"].includes(row.status);
  return <Panel title="Rezervācijas un maksājumu uzskaite" description="Līgumi un rēķini tiek reģistrēti no ārējās sistēmas. Bankas pārskaitījumi netiek veikti.">
    <SelectRecord label="Rezervācija" value={selected} onChange={setSelected} options={snapshot.reservations.map(item => [item.id, `${item.number} · ${partner(snapshot, item.partnerId)} · ${statusLabel(item.status)}`])} />
    {row ? <div key={`${row.id}:${row.revision}`} className="mt-5 space-y-5">
      <Facts rows={[
        ["Rezervācija", row.number], ["ID / versija", `${row.id} / ${row.revision}`], ["Partneris", partner(snapshot, row.partnerId)], ["Pakomāts", locker(snapshot, row.lockerId)],
        ["Statuss", statusLabel(row.status)], ["Daļa", bps(row.shareBps)], ["Neto / PVN", `${money(row.netCents)} / ${money(row.vatCents)} (${bps(row.vatBps)})`],
        ["Kopā ar PVN", money(row.grossCents)], ["Saņemts ar PVN", money(row.receivedCents)],
        ["Atlikums", money((BigInt(row.grossCents) - BigInt(row.receivedCents)).toString())], ["Turējuma termiņš", date(row.expiresAt)],
        ["Līgums", row.contractNo || "Nav reģistrēts"], ["Līguma datums", date(row.contractOn)], ["Dalības periods", `${date(row.startOn)} — ${date(row.endOn)}`],
        ["Rēķins", row.invoiceNo || "Nav reģistrēts"], ["Rēķina datums / apmaksas termiņš", `${date(row.invoiceOn)} / ${date(row.dueOn)}`],
        ["Piešķirtā daļa", row.shareId || "Vēl nav piešķirta"], ["Piezīme", row.note || "Nav"], ["Atcelšanas iemesls", row.cancelReason || "Nav"],
      ]} />
      <Disclosure title="Līguma reģistrēšana">
        <CommandForm action="reservation.contract" title="Reģistrēt līgumu" initial={{ ...row }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.status !== "reserved" ? "Līgumu reģistrē rezervētam ierakstam." : undefined} />
      </Disclosure>
      <Disclosure title="Ārējā rēķina reģistrēšana">
        <CommandForm action="reservation.invoice" title="Reģistrēt rēķinu" initial={{ ...row }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.status !== "contract" ? "Vispirms jābūt reģistrētam līgumam." : undefined} />
      </Disclosure>
      <Disclosure title="Saņemts maksājums / negatīva korekcija">
        <p className="mb-4 text-sm text-slate-600">Pozitīva summa ir bankā saņemtais maksājums. Negatīva summa labo iepriekšējo ierakstu tikai pirms pilnas apmaksas; pilnībā apmaksāta un piešķirta daļa šeit nav labojama. Norādi unikālu bankas atsauci un pamatojumu.</p>
        <CommandForm action="reservation.payment" title="Reģistrēt bankas maksājumu" initial={{ id: row.id }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.status !== "invoiced" || Boolean(row.shareId) ? "Maksājumu uzskaite atļauta izrakstītam, vēl pilnībā neapmaksātam rēķinam." : undefined} />
      </Disclosure>
      <Disclosure title="Pagarināt rezervāciju">
        <CommandForm action="reservation.extend" title="Pagarināt turējumu" initial={{ id: row.id }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={terminal ? "Noslēgtu rezervāciju nevar pagarināt." : undefined} />
      </Disclosure>
      <Disclosure title="Atcelt rezervāciju">
        <CommandForm action="reservation.cancel.admin" title="Atcelt rezervāciju ar pamatojumu" initial={{ id: row.id }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={terminal || BigInt(row.receivedCents) !== BigInt(0) ? "Atcelšana nav pieejama noslēgtai rezervācijai vai kamēr ir nekoriģēti maksājumi." : undefined} />
      </Disclosure>
      <Disclosure title="Maksājumu vēsture">
        {snapshot.payments.filter(item => item.reservationId === row.id).length ? <ul className="space-y-3">{snapshot.payments.filter(item => item.reservationId === row.id).map(item => <li key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><Facts rows={[["Datums", item.paidOn], ["Summa ar PVN", money(item.amountCents)], ["Bankas atsauce", item.reference], ["Ieraksta ID", item.id]]} /></li>)}</ul> : <Empty>Maksājumi nav reģistrēti.</Empty>}
      </Disclosure>
    </div> : <div className="mt-4"><Empty>Izvēlies rezervāciju. Nav pieejama patvaļīga finanšu ierakstu dzēšana.</Empty></div>}
  </Panel>;
}

function Registry({ snapshot, execute, entityId }: Context) {
  const [selected, setSelected] = useState(entityId || "");
  const row = snapshot.shares.find(item => item.id === selected);
  return <>
    <Panel title="Vienotais daļu reģistrs" description="Esošas daļas procentu un sākotnējā ieguldījuma pārrakstīšana nav pieejama. Izmaiņām beidz veco periodu un veido jaunu pamatotu ierakstu.">
      <SelectRecord label="Daļas ieraksts" value={selected} onChange={setSelected} options={snapshot.shares.map(item => [item.id, `${partner(snapshot, item.partnerId)} · ${locker(snapshot, item.lockerId)} · ${bps(item.shareBps)} · ${item.contractNo} · ${statusLabel(item.status)}`])} />
      {row ? <div key={`${row.id}:${row.revision}`} className="mt-5 space-y-5">
        <Facts rows={[["ID / versija", `${row.id} / ${row.revision}`], ["Partneris", partner(snapshot, row.partnerId)], ["Pakomāts", locker(snapshot, row.lockerId)], ["Daļa", bps(row.shareBps)], ["Ieguldījums bez PVN", money(row.investmentCents)], ["Līgums", row.contractNo], ["Periods", `${row.startOn} — ${row.endOn}`], ["Statuss", statusLabel(row.status)], ["Rezervācija", row.reservationId || "Manuāls ieraksts"]]} />
        <Disclosure title="Noslēgt daļas periodu"><CommandForm action="share.end" title="Noslēgt daļu" initial={{ id: row.id, endOn: row.endOn }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.status !== "active" ? "Šī daļa jau ir noslēgta." : undefined} /></Disclosure>
      </div> : <div className="mt-4"><Empty>Izvēlies daļu, lai apskatītu līgumu un beigu datumu.</Empty></div>}
    </Panel>
    <Panel title="Reģistrēt manuālu daļu" description="Izmanto pārbaudīta vēsturiska vai ārpus sistēmas noslēgta līguma reģistrēšanai. Kapacitāti un piekļuvi pārbauda serveris.">
      <CommandForm action="share.add" title="Pievienot daļu" expectedRevision={0} snapshot={snapshot} execute={execute} disabledReason={!snapshot.profiles.length || !snapshot.lockers.length ? "Nepieciešams vismaz viens partneris un pakomāts." : undefined} />
    </Panel>
  </>;
}

function Monthly({ snapshot, execute, entityId }: Context) {
  const initial = snapshot.months.find(row => row.id === entityId);
  const [lockerId, setLockerId] = useState(initial?.lockerId || (snapshot.lockers.some(row => row.id === entityId) ? entityId! : ""));
  const [month, setMonth] = useState(initial?.month || "");
  const row = snapshot.months.find(item => item.lockerId === lockerId && item.month === month);
  return <Panel title="Mēneša faktiskie neto dati" description="Sūtījumi, paletes un visas papildu vietu rindas tiek saglabātas vienā monthly.save komandā. Nav datu nav tas pats, kas nulle. Jau atskaitītu pārvešanas maksu neatņem atkārtoti.">
    <div className="grid gap-4 sm:grid-cols-2"><SelectRecord label="Pakomāts" value={lockerId} onChange={setLockerId} options={snapshot.lockers.map(item => [item.id, item.name])} /><label className="text-sm font-medium">Mēnesis<input className={inputClass} type="month" value={month} onChange={event => setMonth(event.target.value)} /></label></div>
    {snapshot.months.length > 0 && <div className="mt-4"><SelectRecord label="Atvērt saglabātu mēnesi" value={row?.id || ""} onChange={id => { const item = snapshot.months.find(record => record.id === id); if (item) { setLockerId(item.lockerId); setMonth(item.month); } }} options={snapshot.months.map(item => [item.id, `${locker(snapshot, item.lockerId)} · ${item.month} · ${item.complete ? "pilns" : "nepilns"}`])} /></div>}
    {lockerId && month && snapshot.lockers.some(item => item.id === lockerId) ? <div className="mt-5 space-y-5">
      {row ? <Facts rows={[["Versija", row.revision], ["Datu pilnīgums", row.complete ? "Pilns mēnesis" : "Nepilns mēnesis"], ["Dati līdz", row.dataUntil], ["Sūtījumi neto", money(row.parcelRevenueCents)], ["Paletes neto", money(row.storageRevenueCents)], ["Papildu vietas neto", money(row.extrasRevenueCents)], ["Citi neto", money(row.otherRevenueCents)], ["Kopējie neto ieņēmumi", money(row.totalRevenueCents)]]} /> : <Empty>Šim mēnesim vēl nav datu. Aizpildi faktisko uzskaiti; tukši lauki netiek pasniegti kā nulles ieņēmumi.</Empty>}
      <CommandForm key={`${lockerId}:${month}:${row?.revision ?? 0}`} action="monthly.save" title="Saglabāt visu mēnesi atomiski" initial={row ? { ...row } : { lockerId, month, extraRows: [] }} fixed={["lockerId", "month"]} expectedRevision={row?.revision ?? 0} snapshot={snapshot} execute={execute} />
    </div> : <div className="mt-4"><Empty>Izvēlies pakomātu un mēnesi.</Empty></div>}
  </Panel>;
}

function Payouts({ snapshot, execute, entityId }: Context) {
  const [selected, setSelected] = useState(entityId || "");
  const row = snapshot.payouts.find(item => item.id === selected);
  const profile = row ? snapshot.profiles.find(item => item.id === row.partnerId) : null;
  return <>
    <Panel title="Pusgada aprēķins un korekcijas" description="Janvāris–jūnijs izmaksājams jūlijā; jūlijs–decembris — janvārī. Serveris nepieļauj atvērtu vai nepilnīgu periodu finalizēšanu.">
      <p className="mb-4 text-sm leading-6 text-slate-600">Atkārtots aprēķins nepārraksta jau izmaksātu dokumentu. Perioda starpība tiek uzskaitīta atsevišķā korekcijā, kas var būt arī negatīva. Šī darbība neveic bankas maksājumu.</p>
      <CommandForm action="payout.generate" title="Aprēķināt pusgadu / korekciju" expectedRevision={0} snapshot={snapshot} execute={execute} />
    </Panel>
    <Panel title="Izmaksu dokumenti">
      <SelectRecord label="Izmaksa" value={selected} onChange={setSelected} options={snapshot.payouts.map(item => [item.id, `${partner(snapshot, item.partnerId)} · ${item.periodStart}—${item.periodEnd} · ${statusLabel(item.kind)} · ${money(item.grossCents)} · ${statusLabel(item.status)}`])} />
      {row ? <div className="mt-5 space-y-5" key={`${row.id}:${row.revision}`}>
        <Facts rows={[
          ["Dokumenta ID / versija", `${row.id} / ${row.revision}`], ["Partneris", partner(snapshot, row.partnerId)],
          ["Periods", `${row.periodStart} — ${row.periodEnd}`], ["Veids", statusLabel(row.kind)], ["Statuss", statusLabel(row.status)],
          ["Neto summa (ar zīmi)", money(row.amountCents)], ["PVN", `${money(row.vatCents)} (${bps(row.vatBps)})`], ["Izmaksa kopā (ar zīmi)", money(row.grossCents)],
          ["Dokumenta bankas momentuzņēmums", row.maskedIban || "Nav fiksēts"], ["Dokumenta bankas versija", row.bankRevision ?? "Nav fiksēta"],
          ["Bankas pārbaude", row.bankValid ? "Derīga šim dokumentam" : "Nepieciešama pārbaude"], ["Pašreizējā partnera bankas versija", profile?.bankRevision ?? "Nav datu"],
          ["Pārskaitījuma datums", date(row.paidOn)], ["Bankas atsauce", row.reference || "Nav reģistrēta"], ["Partnera rēķins / atsauce", row.partnerInvoiceNo || "Nav norādīts"],
        ]} />
        <Disclosure title="Aprēķina rindas">{snapshot.payoutLines.some(item => item.payoutId === row.id) ? <ul className="space-y-3">{snapshot.payoutLines.filter(item => item.payoutId === row.id).map(item => <li key={item.id} className="rounded-xl bg-slate-50 p-3"><Facts rows={[["Pakomāts", locker(snapshot, item.lockerId)], ["Summa ar zīmi", money(item.amountCents)], ["Avota versija", item.sourceRevision]]} /></li>)}</ul> : <Empty>Aprēķina rindas nav atgrieztas šajā atlasē.</Empty>}</Disclosure>
        {row.status === "paid" ? <p role="note" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">Izmaksāts dokuments ir nemaināms. Nepieciešamās izmaiņas reģistrē, pārrēķinot attiecīgo pusgadu atsevišķai korekcijai.</p> : <>
          <Disclosure title="Pārskatīt un apstiprināt bankas momentuzņēmumu">
            <p className="mb-4 text-sm text-slate-600">Pārbaudi saņēmēju, summas zīmi un bankas rekvizītu pārbaudīto versiju. Apstiprinātais dokuments fiksē šī brīža rekvizītus; vēlāka profila maiņa tos nepārraksta.</p>
            <CommandForm action="payout.approve" title={row.status === "approved" ? "Atkārtoti apstiprināt aktuālo bankas momentuzņēmumu" : "Apstiprināt izmaksas dokumentu"} initial={{ id: row.id }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={!profile || profile.bankRevision < 1 || profile.bankVerifiedRevision !== profile.bankRevision ? "Vispirms jāpārbauda partnera pašreizējā bankas datu versija." : undefined} />
          </Disclosure>
          <Disclosure title="Manuāli atzīmēt ārēji veiktu izmaksu">
            <p className="mb-4 text-sm text-slate-600">Atzīmē tikai bankā jau izpildītu un pārbaudītu darījumu ar bankas atsauci. Sistēma pārskaitījumu neveic.</p>
            <CommandForm action="payout.paid" title="Atzīmēt kā izmaksātu" initial={{ id: row.id }} fixed={["id"]} expectedRevision={row.revision} snapshot={snapshot} execute={execute} disabledReason={row.status !== "approved" ? "Vispirms jāapstiprina izmaksas dokuments un bankas momentuzņēmums." : !row.bankValid ? "Bankas momentuzņēmums nav derīgs; darbība bloķēta." : undefined} />
          </Disclosure>
        </>}
      </div> : <div className="mt-4"><Empty>Izvēlies izmaksas dokumentu pārskatīšanai. Arī negatīvas periodu korekcijas saglabājas uzskaitē.</Empty></div>}
    </Panel>
  </>;
}

function Settings({ snapshot, execute }: Context) {
  return <Panel title="Kabineta darbības iestatījumi" description="Publisko katalogu neieslēdz pirms pārbaudītas shēmas, piekļuves un sākuma atlikumiem. Iestatījumu maiņai obligāts pamatojums.">
    {snapshot.settings ? <CommandForm key={`settings:${snapshot.settings.revision}`} action="settings.save" title="Saglabāt iestatījumus" initial={{ ...snapshot.settings }} expectedRevision={snapshot.settings.revision} snapshot={snapshot} execute={execute} /> : <Empty>Iestatījumi nav pieejami. Tukši dati netiek aizstāti ar izdomātām noklusējuma vērtībām.</Empty>}
  </Panel>;
}

function Audit({ snapshot }: Context) {
  const [filter, setFilter] = useState("");
  const visible = snapshot.audit.filter(row => `${row.action} ${row.actorId} ${row.entityId || ""}`.toLocaleLowerCase("lv").includes(filter.toLocaleLowerCase("lv")));
  return <Panel title="Append-only izmaiņu žurnāls" description="Audita ieraksti ir tikai lasāmi; šeit nav labojumu vai dzēšanas darbību. Filtrs darbojas servera atgrieztajā atlasē.">
    <label className="block text-sm font-medium">Meklēt darbību, izpildītāju vai ieraksta ID<input type="search" className={inputClass} value={filter} onChange={event => setFilter(event.target.value)} /></label>
    <ol className="mt-4 space-y-3">{visible.map(row => <li key={row.id} className="min-w-0 rounded-xl border border-slate-200 p-4"><Facts rows={[["Laiks", row.at], ["Darbība", row.action], ["Izpildītājs", row.actorId], ["Ieraksts", row.entityId || "Sistēma"], ["Audita ID", row.id]]} /><details className="mt-3"><summary className="cursor-pointer text-sm font-medium">Darbības metadati</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(row.detail, null, 2)}</pre></details></li>)}</ol>
    {!visible.length && <div className="mt-4"><Empty>Atbilstošu audita ierakstu nav.</Empty></div>}
  </Panel>;
}

export function AdminViews(props: AdminViewsProps) {
  const { view, snapshot, execute, entityId, onExport, onUpload, photoUrl } = props;
  if (snapshot.scope !== "admin" || !snapshot.permissions.canAdminister) return <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Administrēšana nav pieejama ar šī konta tiesībām. Nekādas darbības nav veiktas.</div>;
  const context = { snapshot, execute, entityId };
  const reports = ["partners", "reservations", "registry", "monthly", "payouts"];
  return <div className="min-w-0 space-y-5">
    {snapshot.limits.truncated && <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Atgriezta ierobežota atlase (līdz {snapshot.limits.maxRows} rindām). Kopsummas un izvēlnes neapliecina pilnu uzskaiti; izmanto pārskatītu eksportu pilnai atskaitei.</p>}
    {reports.includes(view) && <div className="flex justify-end"><ExportButton report={view} onExport={onExport} /></div>}
    {view === "overview" && <Overview {...context} />}
    {view === "partners" && <Partners {...context} />}
    {view === "lockers" && <Lockers {...context} onUpload={onUpload} photoUrl={photoUrl} />}
    {view === "reservations" && <Reservations {...context} />}
    {view === "registry" && <Registry {...context} />}
    {view === "monthly" && <Monthly {...context} />}
    {view === "payouts" && <Payouts {...context} />}
    {view === "settings" && <Settings {...context} />}
    {view === "audit" && <Audit {...context} />}
    {view === "applications" && <Panel title="Pieteikumi"><p className="text-sm text-slate-600">Pieteikumu izskatīšana pieejama esošajā pieteikumu pārskatīšanas sadaļā.</p></Panel>}
  </div>;
}
