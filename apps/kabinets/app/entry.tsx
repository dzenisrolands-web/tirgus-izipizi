import Link from "next/link";

export function CabinetEntry({ mode = "overview" }: { mode?: "overview" | "login" | "register" }) {
  const title = mode === "login" ? "Piekļuve partneru kabinetam"
    : mode === "register" ? "Piesakies IziPizi partnerībai" : "Tava partnerība. Vienuviet.";
  return <div className="entry">
    <section className="entry-hero">
      <div>
        <p className="eyebrow">IziPizi · partneriem</p>
        <h1>{title}</h1>
        <p className="lead">Kopā attīstām pārtikas pakomātu tīklu un palīdzam Latvijas ražotājiem sasniegt pircējus.</p>
        <div className="entry-actions">
          <a className="button button-green" href="mailto:rolands.dzenis@izipizi.lv?subject=IziPizi%20partner%C4%ABba">Sazināties par sadarbību ↗</a>
          <a className="button button-outline" href="tel:+37120031552">+371 20031552</a>
        </div>
      </div>
      <aside className="access-card" aria-label="Kabineta gatavība">
        <span className="status">Piekļuve tiek sagatavota</span>
        <h2>Droša vieta partnera informācijai</h2>
        <p>Kabineta pieslēgšanās un partneru datu sadaļas vēl nav atvērtas. Šajā lapā nav jāievada parole vai finanšu dati.</p>
        <p>Ja jau esi IziPizi partneris, par piekļuvi sazinies ar Rolandu Dzeni.</p>
        <a href="mailto:rolands.dzenis@izipizi.lv">rolands.dzenis@izipizi.lv</a>
      </aside>
    </section>
    <section className="planned" aria-labelledby="planned-title">
      <p className="eyebrow">Nākamais posms</p>
      <h2 id="planned-title">Ko paredzēts apvienot kabinetā</h2>
      <div className="feature-grid">
        <article><span>01</span><h3>Mana partnerība</h3><p>Līgumu, pakomātu un dalības informācija tikai attiecīgajam partnerim.</p></article>
        <article><span>02</span><h3>Skaidri pārskati</h3><p>Mēnešu faktiskie dati un atsevišķi marķēti prognožu scenāriji.</p></article>
        <article><span>03</span><h3>Jaunas iespējas</h3><p>Informācija par pieejamu sadarbību un iespēja pieteikt interesi.</p></article>
      </div>
      <p className="fineprint">Šis ir kabineta ieviešanas pamats, nevis aktīvs finanšu portāls. Netiek pieņemti maksājumi vai sniegta garantēta atdeve.</p>
    </section>
    <nav className="entry-links" aria-label="Partneru ieeja">
      {mode !== "login" && <Link href="/login">Esošajiem partneriem</Link>}
      {mode !== "register" && <Link href="/registreties">Interesē partnerība?</Link>}
      {mode !== "overview" && <Link href="/">Atpakaļ uz kabineta sākumu</Link>}
    </nav>
  </div>;
}
