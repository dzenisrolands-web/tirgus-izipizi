import type { ReactNode } from "react";
import Link from "next/link";
import type { AdminFoundationData, AdminScreen } from "../../lib/cabinet-contract";
import { formatMoneyCents, formatShareBps } from "../../lib/cabinet-format";
import styles from "./admin-workspace.module.css";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className={styles.card}><h2>{title}</h2>{children}</section>;
}
function Action({ children }: { children: ReactNode }) {
  return <button type="button" disabled className={styles.button} title="Pamata struktūras priekšskatījumā darbības nav pieslēgtas.">{children}</button>;
}
function Field({ label, value }: { label: string; value: string | number | null | undefined }) {
  return <label className={styles.field}><span>{label}</span><input readOnly value={value ?? "Nav datu"} /></label>;
}
function Table({ label, headings, children }: { label: string; headings: readonly string[]; children: ReactNode }) {
  return <div role="region" aria-label={label} tabIndex={0} className={styles.tableRegion}>
    <table><thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead><tbody>{children}</tbody></table>
  </div>;
}
const partnerStatuses = { pending: "Gaida pārbaudi", approved: "Apstiprināts", rejected: "Noraidīts", suspended: "Apturēts" };
const reservationStatuses = { reserved: "Rezervēts", contract: "Līguma posms", invoiced: "Rēķina posms", paid: "Apmaksāts", cancelled: "Atcelts", expired: "Beidzies" };

export function AdminWorkspace({ screen, data, entityId }: { screen: AdminScreen; data: AdminFoundationData; entityId?: string }) {
  const lockerName = (id: string) => data.lockers.find(row => row.id === id)?.name ?? "Nav datu";
  const partnerName = (id: string) => data.profiles.find(row => row.id === id)?.displayName ?? "Nav datu";
  const locker = data.lockers.find(row => row.id === entityId);
  const profile = data.profiles.find(row => row.id === entityId);
  const reservation = data.reservations.find(row => row.id === entityId);
  const lockerList = <Card title="Pakomātu uzskaites paraugs">
    <p className={styles.note}>Pārdošanu nedrīkst atvērt, kamēr nav saskaņoti katra pakomāta sākuma atlikumi. Nezināms atlikums nav brīva daļa.</p>
    <Table label="Pakomātu parauga dati" headings={["Pakomāts", "Stāvoklis", "Partneru daļa", "Pieejamība", "Cena par 1 %"]}>
      {data.lockers.map(row => <tr key={row.id}><th scope="row"><Link href={`/admin/pakomati/${row.id}`}>{row.name}</Link><small>{row.city}</small></th>
        <td>{row.status === "operating" ? "Darbojas" : row.status === "planned" ? "Plānots" : "Slēgts"} · paraugs</td>
        <td>{formatShareBps(row.totalShareBps)}</td><td>{row.inventory === "verified" ? formatShareBps(row.availableShareBps) : "Nav apstiprināta"}</td>
        <td>{formatMoneyCents(row.pricePerPercentCents)}</td></tr>)}
    </Table>
    <Link className={styles.link} href="/admin/pakomati/jauns">Jauna pakomāta skata paraugs →</Link>
  </Card>;
  const reservationsList = <Card title="Rezervācijas un maksājumu uzskaite">
    <Table label="Rezervāciju paraugi" headings={["Rezervācija", "Partneris / pakomāts", "Daļa", "Ar PVN", "Saņemts", "Posms"]}>
      {data.reservations.map(row => <tr key={row.id}><th scope="row"><Link href={`/admin/rezervacijas/${row.id}`}>{row.number}</Link></th>
        <td>{partnerName(row.partnerId)}<small>{lockerName(row.lockerId)}</small></td><td>{formatShareBps(row.shareBps)}</td>
        <td>{formatMoneyCents(row.grossCents)}</td><td>{formatMoneyCents(row.receivedCents)}</td><td>{reservationStatuses[row.status]} · paraugs</td></tr>)}
    </Table>
    <p className={styles.muted}>Nav bankas savienojuma vai īstu darījumu. Dokumentu numuri un summas ir izdomāti.</p>
    <Action>Eksportēt rezervācijas — nav pieejams</Action>
  </Card>;

  return <div className={styles.workspace}>
    {screen === "overview" && <>
      <section className={styles.hero}><p>Vienota uzskaite · parauga režīms</p><h2>Katram pakomātam skaidrs stāsts.</h2><p>Partneri, daļas un darījumu posmi vienuviet. Šajā pamatā visas izmaiņas ir atspējotas.</p></section>
      <div className={styles.metrics}>
        <Card title="Pakomātu piemēri"><strong>{data.lockers.length}</strong><p>Izdomātas vietas, ne reālais tīkla skaits</p></Card>
        <Card title="Partneru piemēri"><strong>{data.profiles.length}</strong><p>Nav īstu kontu vai pārbaudes rezultātu</p></Card>
        <Card title="Datu pieslēgums"><strong>Nav aktīvs</strong><p>Sākuma atlikumi nav saskaņoti</p></Card>
      </div>{lockerList}{reservationsList}
    </>}
    {screen === "lockers" && lockerList}
    {screen === "locker" && <>
      <Card title={entityId === "new" ? "Jauna pakomāta skata paraugs" : locker?.name ?? "Pakomāts"}>
        <p className={styles.muted}>Lauki tikai lasāmi. Šis skats nepievieno un nemaina fizisku pakomātu vai tā nodalījumus.</p>
        <div className={styles.fields}>
          <Field label="Nosaukums" value={locker?.name} /><Field label="Pilsēta" value={locker?.city} />
          <Field label="Partneriem pārdodamā daļa" value={formatShareBps(locker?.totalShareBps ?? null)} />
          <Field label="Cena par 1 % bez PVN" value={formatMoneyCents(locker?.pricePerPercentCents ?? null)} />
          <Field label="Palešu vietas" value={locker?.palletPlaces} /><Field label="Sākuma atlikuma pārbaude" value="Nav apstiprināta" />
        </div>
        <div className={styles.actions}><Action>Saglabāt pakomātu</Action><Action>Augšupielādēt attēlu</Action><Action>Ierakstīt vēsturisku daļu</Action></div>
      </Card>
      <Card title="Mēneša datu struktūra">
        <Table label="Mēneša datu paraugi" headings={["Mēnesis", "Sūtījumi", "Neto apgrozījums", "Parauga partnera daļa", "Pilnīgums"]}>
          {data.months.filter(row => row.lockerId === entityId).map(row => <tr key={row.month}><th scope="row">{row.month}</th><td>{row.parcels ?? "Nav datu"}</td>
            <td>{formatMoneyCents(row.netRevenueCents)}</td><td>{formatMoneyCents(row.partnerRevenueCents)}</td>
            <td>{row.status === "missing" ? "Trūkst datu" : row.status === "provisional" ? "Provizoriski" : "Pilns piemērs"}</td></tr>)}
        </Table>
        <p className={styles.note}>Sūtījumu neto ieņēmumi, paletes, papildu vietas un citas summas vēl nav savienotas ar datubāzi. Aprēķinu nevar apstiprināt.</p>
        <Action>Saglabāt mēneša datus</Action>
      </Card>
      <Card title="Plāna un papildu vietu struktūra"><p>Jaudas, scenāriju un papildu nomas parametri tiks pieslēgti pēc datu modeļa pārskatīšanas. Noklusēti ieņēmumi netiek izdomāti.</p><Action>Saglabāt plānu un vietas</Action></Card>
    </>}
    {screen === "partners" && <Card title="Partneru pārskatīšanas struktūra">
      <Table label="Partneru paraugi" headings={["Partneris", "Veids", "Statuss", "Identitāte", "NDA"]}>
        {data.profiles.map(row => <tr key={row.id}><th scope="row"><Link href={`/admin/partneri/${row.id}`}>{row.displayName}</Link><small>{row.email}</small></th>
          <td>{row.partnerType === "company" ? "Uzņēmums" : "Privātpersona"}</td><td>{partnerStatuses[row.status]} · paraugs</td>
          <td>{row.idVerified ? "Atzīmēta piemērā" : "Nav pārbaudīta"}</td><td>{row.ndaSignedOn ?? "Nav parakstīts"}</td></tr>)}
      </Table><Action>Pievienot esošu partneri</Action>
    </Card>}
    {screen === "partner" && <Card title={profile?.displayName ?? "Partnera profils"}>
      <p className={styles.note}>Šis ir izdomāts profils. Nav īstas identitātes, NDA, bankas datu pārbaudes vai admina pilnvaru.</p>
      <div className={styles.fields}>
        <Field label="Kontaktpersona" value={profile?.displayName} /><Field label="E-pasts · piemērs" value={profile?.email} />
        <Field label="Uzņēmums" value={profile?.companyName} /><Field label="Statuss · piemērs" value={profile ? partnerStatuses[profile.status] : null} />
        <Field label="NDA datums · piemērs" value={profile?.ndaSignedOn} /><Field label="Bankas pieslēgums" value="Nav pieejams" />
      </div><div className={styles.actions}><Action>Apstiprināt partneri</Action><Action>Apturēt piekļuvi</Action><Action>Saglabāt NDA un pārbaudes</Action></div>
    </Card>}
    {screen === "reservations" && reservationsList}
    {screen === "reservation" && reservation && <>
      <Card title={reservation.number}>
        <p>{partnerName(reservation.partnerId)} · {lockerName(reservation.lockerId)}</p>
        <ol className={styles.steps}>{["Pārbaude un NDA", "Līgums", "Rēķins", "Apmaksa", "Daļa"].map(label => <li key={label}>{label}</li>)}</ol>
        <div className={styles.fields}>
          <Field label="Daļa no neto apgrozījuma" value={formatShareBps(reservation.shareBps)} />
          <Field label="Posms · paraugs" value={reservationStatuses[reservation.status]} />
          <Field label="Summa bez PVN" value={formatMoneyCents(reservation.netCents)} />
          <Field label="PVN" value={formatMoneyCents(reservation.vatCents)} />
          <Field label="Kopā ar PVN" value={formatMoneyCents(reservation.grossCents)} />
          <Field label="Saņemts · izdomāts piemērs" value={formatMoneyCents(reservation.receivedCents)} />
          <Field label="Līguma numurs · piemērs" value={reservation.contractNumber} /><Field label="Rēķina numurs · piemērs" value={reservation.invoiceNumber} />
        </div><p className={styles.muted}>Darbības vēl nav pieslēgtas. Šeit netiek izrakstīts rēķins, veikts maksājums vai reģistrētas īpašumtiesības.</p>
        <div className={styles.actions}><Action>Saglabāt līgumu</Action><Action>Reģistrēt rēķinu</Action><Action>Reģistrēt maksājumu</Action><Action>Atcelt rezervāciju</Action></div>
      </Card>
    </>}
    {screen === "registry" && <Card title="Daļu reģistra struktūra">
      <p>Viena pārskatāma uzskaite katrai daļai. Vēsturisko datu imports un procentu mēroga saskaņošana vēl nav veikta.</p>
      <Table label="Izdomāto daļu reģistrs" headings={["Pakomāts", "Partneris", "Daļa", "Ieguldījums bez PVN", "Līgums", "Periods"]}>
        {data.shares.map(row => <tr key={row.id}><th scope="row">{lockerName(row.lockerId)}</th><td>{partnerName(row.partnerId)}</td>
          <td>{formatShareBps(row.shareBps)}</td><td>{formatMoneyCents(row.investmentCents)}</td><td>{row.contractNumber}</td><td>{row.startOn} — {row.endOn}</td></tr>)}
      </Table><Action>Eksportēt daļu reģistru</Action>
    </Card>}
    {screen === "payouts" && <Card title="Pusgada izmaksu struktūra">
      <p className={styles.note}>Izmaksa nav iespējama bez pilniem perioda datiem un bankas pārbaudes. Jau izmaksātu vēsturi paredzēts saglabāt nemainīgu.</p>
      <Table label="Izmaksu paraugi" headings={["Partneris", "Periods", "Bez PVN", "PVN", "Stāvoklis", "Bankas pārbaude"]}>
        {data.payouts.map(row => <tr key={row.id}><th scope="row">{partnerName(row.partnerId)}</th><td>{row.periodStart} — {row.periodEnd}</td>
          <td>{formatMoneyCents(row.amountCents)}</td><td>{formatMoneyCents(row.vatCents)}</td><td>{row.status === "incomplete" ? "Trūkst datu" : row.status} · paraugs</td>
          <td>{row.bankVerified ? "Atzīmēta paraugā" : "Nav pārbaudīta"}</td></tr>)}
      </Table><div className={styles.actions}><Action>Aprēķināt pusgada izmaksas</Action><Action>Atzīmēt izmaksu</Action><Action>Eksportēt pārskatu</Action></div>
    </Card>}
    {screen === "settings" && <Card title="Iestatījumu struktūra">
      <div className={styles.fields}>
        <Field label="Rezervācijas ilgums dienās" value={data.settings.holdDays} />
        <Field label="PVN likmes piemērs" value={formatShareBps(data.settings.vatBps)} />
        <Field label="Pending profila rezervāciju limits" value={data.settings.pendingMaxActive} />
        <Field label="Sākuma atlikumu saskaņošana" value={data.settings.openingBalancesReconciled ? "Atzīmēta paraugā" : "Nav veikta"} />
      </div><Action>Saglabāt iestatījumus</Action>
    </Card>}
    {screen === "audit" && <Card title="Izmaiņu žurnāla struktūra">
      <p>Parauga ieraksti, ne produkcijas audits. Reālais append-only žurnāls tiks pieslēgts kopā ar darījumu modeli.</p>
      <Table label="Audita ierakstu paraugi" headings={["Laiks", "Veicējs", "Darbība", "Objekts"]}>
        {data.audit.map(row => <tr key={row.id}><th scope="row">{row.at}</th><td>{row.actorLabel}</td><td>{row.actionLabel}</td><td>{row.objectLabel}</td></tr>)}
      </Table>
    </Card>}
  </div>;
}
