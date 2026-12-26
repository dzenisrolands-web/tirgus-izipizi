import type { ReactNode } from "react";
import Link from "next/link";
import type {
  CabinetPayout,
  CabinetReservation,
  PartnerFoundationData,
  PartnerScreen,
} from "../../lib/cabinet-contract";
import { formatMoneyCents, formatShareBps } from "../../lib/cabinet-format";
import styles from "./partner-workspace.module.css";

const foundationNote = "Pamata versijas priekšskatījums — darbības un datu saglabāšana nav pieejamas.";
const reservationLabels: Record<CabinetReservation["status"], string> = {
  reserved: "Rezervēts",
  contract: "Līguma posms",
  invoiced: "Rēķina posms",
  paid: "Apmaksāts",
  cancelled: "Atcelts",
  expired: "Termiņš beidzies",
};
const payoutLabels: Record<CabinetPayout["status"], string> = {
  incomplete: "Trūkst datu",
  draft: "Aprēķina melnraksts",
  approved: "Apstiprināts piemērs",
  paid: "Izmaksāts piemērs",
};

function Badge({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <span className={muted ? styles.badgeMuted : styles.badge}>{children}</span>;
}

function DisabledAction({ children }: { children: ReactNode }) {
  return <button type="button" className={styles.button} disabled title={foundationNote}>{children}</button>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

function LockerIllustration() {
  return (
    <svg className={styles.lockerArt} viewBox="0 0 320 148" fill="none" aria-hidden="true">
      <ellipse cx="160" cy="136" rx="130" ry="7" fill="#101d2a" />
      <rect x="38" y="17" width="244" height="115" rx="7" fill="#53f3a4" />
      <path d="M99 17v115M160 17v115M221 17v115M38 55h122M38 93h122M221 55h61M221 93h61" stroke="#192635" strokeWidth="3" />
      <rect x="173" y="34" width="35" height="40" rx="4" fill="#192635" />
      <rect x="180" y="41" width="21" height="17" rx="2" fill="#e9fff4" />
      <path d="M181 65h19M83 33v9M83 72v9M83 110v9M144 33v9M144 72v9M144 110v9M266 33v9M266 72v9M266 110v9" stroke="#192635" strokeWidth="3" strokeLinecap="round" />
      <circle cx="191" cy="100" r="12" fill="#7a1fd0" />
      <path d="m186 100 4 4 7-8" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MonthlyResults({ data }: { data: PartnerFoundationData }) {
  const ownLockerIds = new Set(data.shares.filter((share) => share.partnerId === data.profile.id).map((share) => share.lockerId));
  const months = data.months.filter((month) => ownLockerIds.has(month.lockerId));
  return (
    <section className={styles.card}>
      <div className={styles.sectionHead}>
        <div><p className={styles.eyebrow}>Darbība mēnešos</p><h2>Manu daļu rezultāti</h2></div>
        <Badge muted>Izdomāti dati</Badge>
      </div>
      <p className={styles.muted}>Piemēra pakomātu neto apgrozījums un partnera daļas ieņēmumi. Tie nav ienākumu solījums.</p>
      {months.length === 0 ? <Empty>Mēnešu rezultāti vēl nav pieejami.</Empty> : (
        <div className={styles.tableRegion} role="region" aria-label="Partnera mēnešu rezultātu piemēri" tabIndex={0}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Periods / pakomāts</th><th scope="col">Sūtījumi</th><th scope="col">Neto apgrozījums</th><th scope="col">Partnera ieņēmumi</th><th scope="col">Datu statuss</th></tr></thead>
            <tbody>{months.map((month, index) => (
              <tr key={`${month.lockerId}-${month.month}-${index}`}>
                <th scope="row">{month.month}<small>{data.lockers.find((locker) => locker.id === month.lockerId)?.name ?? "Pakomāts nav norādīts"}</small></th>
                <td>{month.parcels ?? "Nav datu"}</td>
                <td>{formatMoneyCents(month.netRevenueCents)}</td>
                <td className={styles.strong}>{formatMoneyCents(month.partnerRevenueCents)}</td>
                <td><Badge muted={month.status !== "complete"}>{month.status === "missing" ? "Trūkst datu" : month.status === "provisional" ? "Provizoriski" : "Pilns piemērs"}</Badge></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Overview({ data }: { data: PartnerFoundationData }) {
  const share = data.shares.find((item) => item.partnerId === data.profile.id);
  const payout = data.payouts.find((item) => item.partnerId === data.profile.id);
  return (
    <>
      <section className={styles.welcome}>
        <div><p className={styles.eyebrow}>Partnerība, soli pa solim</p><h2>Mana vieta<br /><strong>pie IziPizi galda.</strong></h2><p>Vienuviet pārskatāmas daļas, rezervācijas un rezultāti — šeit ar izdomātu partnera piemēru.</p><Link className={styles.lightLink} href="/dalas">Apskatīt daļu piemērus <span aria-hidden="true">↗</span></Link></div>
        <LockerIllustration />
      </section>
      <div className={styles.metrics}>
        <section className={`${styles.card} ${styles.mintCard}`}><p className={styles.eyebrow}>Daļas piemērs</p><h2 className={styles.metric}>{share ? formatShareBps(share.shareBps) : "Nav datu"}</h2><p>{share ? data.lockers.find((locker) => locker.id === share.lockerId)?.name ?? "Pakomāts nav norādīts" : "Daļa nav pievienota"}</p><span className={styles.small}>No attiecīgā pakomāta neto apgrozījuma</span></section>
        <section className={styles.card}><p className={styles.eyebrow}>Ieguldījuma piemērs</p><h2 className={styles.metric}>{formatMoneyCents(share?.investmentCents ?? null)}</h2><p className={styles.muted}>Vienas norādītās daļas summa, nevis portfeļa kopsumma.</p></section>
        <section className={styles.card}><p className={styles.eyebrow}>Izmaksas piemērs</p><h2 className={styles.metric}>{formatMoneyCents(payout?.amountCents ?? null)}</h2><p className={styles.muted}>{payout ? payout.amountCents === null ? "Trūkst summas datu" : payoutLabels[payout.status] : "Izmaksas dati nav pieejami"}</p><span className={styles.small}>Nav maksājuma apstiprinājums</span></section>
      </div>
      <MonthlyResults data={data} />
      <section className={`${styles.card} ${styles.inlineCard}`}><div><h2>Skaidrs nākamais solis</h2><p className={styles.muted}>Iepazīsti rezervācijas ceļu un pārbaudi profila piemēra pilnīgumu.</p></div><Link className={styles.textLink} href="/profils">Apskatīt profilu <span aria-hidden="true">→</span></Link></section>
    </>
  );
}

function Shares({ data }: { data: PartnerFoundationData }) {
  const ownShares = data.shares.filter((share) => share.partnerId === data.profile.id);
  return (
    <>
      <section className={styles.sectionIntro}><p className={styles.eyebrow}>Vietas, kas savieno</p><h2>Pakomātu daļu piemēri</h2><p className={styles.muted}>Daļa attiecas uz pakomāta neto apgrozījumu. Pieejamība un nosacījumi šajā priekšskatījumā nav rezervējams piedāvājums.</p></section>
      <div className={styles.twoColumns}>
        {data.lockers.map((locker) => {
          const availabilityConfirmed = locker.inventory === "verified" && locker.availableShareBps !== null;
          return (
            <article key={locker.id} className={styles.lockerCard}>
              <div className={styles.lockerScene}><LockerIllustration /><span>Vietas ilustrācija</span></div>
              <div className={styles.lockerBody}>
                <div className={styles.sectionHead}><div><h3>{locker.name}</h3><p className={styles.muted}>{locker.city}</p></div><Badge muted={locker.status !== "operating"}>{locker.status === "operating" ? "Darbojas · piemērs" : locker.status === "planned" ? "Plānots · piemērs" : "Slēgts · piemērs"}</Badge></div>
                <dl className={styles.facts}>
                  <div><dt>Cena par 1 %</dt><dd>{formatMoneyCents(locker.pricePerPercentCents)}</dd></div>
                  <div><dt>Partneru daļa kopā</dt><dd>{formatShareBps(locker.totalShareBps)}</dd></div>
                  <div><dt>Pieejamā daļa</dt><dd>{availabilityConfirmed ? formatShareBps(locker.availableShareBps) : "Nav apstiprināta"}</dd></div>
                  <div><dt>Palešu vietas</dt><dd>{locker.palletPlaces ?? "Nav datu"}</dd></div>
                </dl>
                <p className={styles.note}>{availabilityConfirmed ? "Norādīta tikai izdomāta pieejamība. Rezervēšana nav ieslēgta." : "Inventārs vai pieejamo daļu apjoms nav pārbaudīts. Pieejamību nevar apstiprināt."}</p>
                <DisabledAction>Rezervēt — nav pieejams</DisabledAction>
              </div>
            </article>
          );
        })}
      </div>
      {data.lockers.length === 0 && <Empty>Pakomātu piemēri nav pieejami. Tas nenozīmē, ka visas daļas ir pārdotas.</Empty>}
      <section className={styles.card}><h2>Manas daļas · piemērs</h2>{ownShares.length === 0 ? <Empty>Šajā piemērā daļu nav.</Empty> : ownShares.map((share) => (
        <div className={styles.holding} key={share.id}><div><h3>{data.lockers.find((locker) => locker.id === share.lockerId)?.name ?? "Pakomāts nav norādīts"}</h3><p className={styles.muted}>{share.contractNumber} · {share.startOn} — {share.endOn}</p></div><strong>{formatShareBps(share.shareBps)}</strong><span>{formatMoneyCents(share.investmentCents)}</span></div>
      ))}</section>
      <p className={styles.small}>{foundationNote} Pakomāta ienākumi nav garantēti.</p>
    </>
  );
}

function ReservationSteps({ status }: { status: CabinetReservation["status"] }) {
  const steps = ["Rezervācija", "Līgums", "Rēķins", "Apmaksa"];
  const current = ["reserved", "contract", "invoiced", "paid"].indexOf(status);
  return <ol className={styles.steps} aria-label="Rezervācijas posmi">{steps.map((step, index) => <li key={step} className={current === index ? styles.currentStep : undefined} aria-current={current === index ? "step" : undefined}><span aria-hidden="true">{index + 1}</span>{step}</li>)}</ol>;
}

function Reservations({ data }: { data: PartnerFoundationData }) {
  const reservations = data.reservations.filter((item) => item.partnerId === data.profile.id);
  return (
    <>
      <p className={styles.muted}>No rezervācijas līdz daļas reģistrēšanai. Zemāk redzams tikai darījuma gaitas piemērs, nevis spēkā esošs darījums.</p>
      {reservations.map((reservation) => <article className={styles.card} key={reservation.id}>
        <div className={styles.sectionHead}><div><p className={styles.eyebrow}>{reservation.number}</p><h2>{data.lockers.find((locker) => locker.id === reservation.lockerId)?.name ?? "Pakomāts nav norādīts"}</h2></div><Badge muted={reservation.status !== "paid"}>{reservationLabels[reservation.status]} · piemērs</Badge></div>
        <ReservationSteps status={reservation.status} />
        <dl className={styles.facts}>
          <div><dt>Daļa no neto apgrozījuma</dt><dd>{formatShareBps(reservation.shareBps)}</dd></div>
          <div><dt>Summa bez PVN</dt><dd>{formatMoneyCents(reservation.netCents)}</dd></div>
          <div><dt>PVN</dt><dd>{formatMoneyCents(reservation.vatCents)}</dd></div>
          <div><dt>Kopā ar PVN</dt><dd>{formatMoneyCents(reservation.grossCents)}</dd></div>
          <div><dt>Saņemtais maksājums · piemērs</dt><dd>{formatMoneyCents(reservation.receivedCents)}</dd></div>
          <div><dt>Termiņš · piemērs</dt><dd>{reservation.expiresAt ?? "Nav norādīts"}</dd></div>
        </dl>
        <div className={styles.documentLine}><span>Līgums: <strong>{reservation.contractNumber ?? "Nav pieejams"}</strong></span><span>Rēķins: <strong>{reservation.invoiceNumber ?? "Nav pieejams"}</strong></span></div>
        <div className={styles.actions}><DisabledAction>Lejupielādēt līgumu</DisabledAction><DisabledAction>Atcelt rezervāciju</DisabledAction></div>
      </article>)}
      {reservations.length === 0 && <section className={styles.card}><h2>Rezervāciju vēl nav</h2><Empty>Šajā izdomātajā piemērā nav rezervāciju ierakstu.</Empty><Link className={styles.textLink} href="/dalas">Iepazīt daļu piemērus →</Link></section>}
      <p className={styles.small}>{foundationNote} Dokumenti netiek ģenerēti un maksājumi netiek veikti.</p>
    </>
  );
}

function Payouts({ data }: { data: PartnerFoundationData }) {
  const payouts = data.payouts.filter((item) => item.partnerId === data.profile.id);
  return (
    <>
      <section className={`${styles.card} ${styles.purpleCard}`}><p className={styles.eyebrow}>Pusgada pārskats</p><h2>Rezultāts vispirms.<br />Izmaksa — pēc pārbaudes.</h2><p>Aprēķinam vajadzīgi pilni perioda dati un pārbaudīta bankas informācija. Trūkstoši dati nav nulle un nenozīmē, ka viss ir izmaksāts.</p></section>
      {payouts.map((payout) => <article className={styles.card} key={payout.id}>
        <div className={styles.sectionHead}><div><p className={styles.eyebrow}>Izmaksas perioda piemērs</p><h2>{payout.periodStart} — {payout.periodEnd}</h2></div><Badge muted={payout.status !== "paid" || payout.amountCents === null}>{payout.amountCents === null ? "Trūkst summas datu" : payoutLabels[payout.status]}</Badge></div>
        <dl className={styles.facts}>
          <div><dt>Izmaksas summa</dt><dd className={styles.largeValue}>{formatMoneyCents(payout.amountCents)}</dd></div>
          <div><dt>PVN</dt><dd>{formatMoneyCents(payout.vatCents)}</dd></div>
          <div><dt>Bankas pārbaudes piemērs</dt><dd>{payout.bankVerified ? "Pārbaudīta · izdomāts piemērs" : "Nav pārbaudīta"}</dd></div>
        </dl>
        {(payout.status === "incomplete" || payout.amountCents === null) && <p className={styles.note}>Aprēķins nav pilnīgs. Izmaksājamo summu nevar apstiprināt, un šis ieraksts nav izmaksas apliecinājums.</p>}
        <DisabledAction>Eksportēt pārskatu</DisabledAction>
      </article>)}
      {payouts.length === 0 && <Empty>Izmaksu pārskatu nav. Izmaksu stāvoklis nav zināms.</Empty>}
      <MonthlyResults data={data} />
      <p className={styles.small}>{foundationNote} Šeit nenotiek naudas pārskaitījumi.</p>
    </>
  );
}

function ReadonlyField({ label, value }: { label: string; value: string | null }) {
  return <label className={styles.field}><span>{label}</span><input readOnly value={value || "Nav norādīts"} /></label>;
}

function Profile({ data }: { data: PartnerFoundationData }) {
  const profile = data.profile;
  const statusLabels = { pending: "Gaida pārbaudi", approved: "Apstiprināts", rejected: "Noraidīts", suspended: "Apturēts" };
  const maskedBank = profile.bank.maskedIban && /[*•●]/.test(profile.bank.maskedIban) ? profile.bank.maskedIban : null;
  return (
    <>
      <section className={`${styles.card} ${styles.inlineCard}`}><div><p className={styles.eyebrow}>Izdomāts partnera profils</p><h2>{profile.displayName}</h2><p className={styles.muted}>Publisks piemērs, nevis autentificēta lietotāja konts.</p></div><Badge muted={profile.status !== "approved"}>{statusLabels[profile.status]} · piemērs</Badge></section>
      <div className={styles.twoColumns}>
        <section className={styles.card}><h2>Kontaktinformācija</h2><p className={styles.muted}>Lauki ir tikai lasāmi. Izmaiņas netiek saglabātas.</p>
          <ReadonlyField label="Partnera veids" value={profile.partnerType === "company" ? "Uzņēmums" : "Privātpersona"} />
          <ReadonlyField label="Vārds / nosaukums" value={profile.displayName} />
          {profile.partnerType === "company" && <ReadonlyField label="Uzņēmums" value={profile.companyName} />}
          <ReadonlyField label="E-pasts · piemērs" value={profile.email} /><ReadonlyField label="Tālrunis · piemērs" value={profile.phone} /><ReadonlyField label="Adrese · piemērs" value={profile.address} />
          <DisabledAction>Saglabāt izmaiņas</DisabledAction>
        </section>
        <div className={styles.stack}>
          <section className={styles.card}><h2>Pārbaudes un dokumenti</h2><dl className={styles.details}><div><dt>Identitātes pārbaude</dt><dd>{profile.idVerified ? "Atzīmēta piemērā" : "Nav veikta"}</dd></div><div><dt>Konfidencialitātes vienošanās</dt><dd>{profile.ndaSignedOn ?? "Nav parakstīta"}</dd></div></dl><p className={styles.small}>Norādes atspoguļo tikai parauga datus, nevis faktisku pārbaudi vai parakstu.</p><DisabledAction>Pievienot dokumentu</DisabledAction></section>
          <section className={`${styles.card} ${styles.softCard}`}><h2>Bankas informācija</h2><ReadonlyField label="IBAN · tikai maskēts piemērs" value={maskedBank} /><p className={styles.muted}>{profile.bank.verification === "unavailable" ? "Bankas pārbaude nav pieejama." : profile.bank.verification === "needs-review" ? "Piemērā nepieciešama bankas datu pārbaude." : "Pārbaudes statuss ir tikai izdomāts piemērs."}</p><p className={styles.small}>Neievadi konta numuru vai citus sensitīvus datus. Banku savienojuma nav.</p></section>
        </div>
      </div>
    </>
  );
}

function Join() {
  return (
    <>
      <section className={styles.welcome}><div><p className={styles.eyebrow}>Iepazīsti partnerību</p><h2>Labs sākums ir<br /><strong>skaidrs ceļš.</strong></h2><p>Apskati, kā nākotnē varētu noritēt pieteikšanās. Šī nav reģistrācija vai ieguldījuma pieņemšana.</p></div><LockerIllustration /></section>
      <div className={styles.twoColumns}>
        <section className={styles.card}><h2>Pieteikuma priekšskatījums</h2><p className={styles.muted}>Tikai lasāma struktūra. Neievadi personas datus; pieteikumus vēl nepieņemam.</p><ReadonlyField label="Partnera veids" value="Privātpersona vai uzņēmums" /><ReadonlyField label="Vārds / uzņēmuma nosaukums" value={null} /><ReadonlyField label="E-pasts" value={null} /><ReadonlyField label="Interesējošā vieta" value={null} /><DisabledAction>Nosūtīt pieteikumu — nav pieejams</DisabledAction><p className={styles.small}>{foundationNote}</p></section>
        <section className={styles.card}><p className={styles.eyebrow}>Kā tas būtu paredzēts</p><h2>No intereses līdz partnerībai</h2><ol className={styles.journey}><li><span>01</span><div><h3>Pieteikums</h3><p>Kontaktinformācija un interese par pakomāta vietu.</p></div></li><li><span>02</span><div><h3>Profila pārbaude</h3><p>Identitāte, partnerības nosacījumi un nepieciešamie dokumenti.</p></div></li><li><span>03</span><div><h3>Daļas izvēle un līgums</h3><p>Tikai pēc inventāra, pieejamības un līguma pārbaudes.</p></div></li><li><span>04</span><div><h3>Rezultātu pārskati</h3><p>Periodu dati un aprēķini; ienākumi nav garantēti.</p></div></li></ol><Link className={styles.textLink} href="/dalas">Skatīt pakomātu piemērus →</Link></section>
      </div>
    </>
  );
}

export function PartnerWorkspace({ screen, data }: { screen: PartnerScreen; data: PartnerFoundationData }) {
  return (
    <div className={styles.workspace}>
      {screen === "overview" && <Overview data={data} />}
      {screen === "shares" && <Shares data={data} />}
      {screen === "reservations" && <Reservations data={data} />}
      {screen === "payouts" && <Payouts data={data} />}
      {screen === "profile" && <Profile data={data} />}
      {screen === "join" && <Join />}
    </div>
  );
}
