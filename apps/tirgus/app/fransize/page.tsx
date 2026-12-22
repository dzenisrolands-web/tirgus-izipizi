import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, MapPin, Network, Sprout } from "lucide-react";
import { FRANCHISE_CABINET, FRANCHISE_INTERESTS, FRANCHISE_REGISTER } from "@/lib/franchise-contract";
import { Contact } from "@/components/franchise/shared";

export const metadata: Metadata = {
  title: "IziPizi partnerība — vietējais kļūst tuvāks",
  description: "Attīstīsim pārtikas pakomātu tīklu kopā. Iepazīsti IziPizi sadarbības iespējas un piesaki savu ieceri.",
  alternates: { canonical: "/fransize" },
  openGraph: {
    url: "https://tirgus.izipizi.lv/fransize",
    title: "IziPizi partnerība — vietējais kļūst tuvāks",
    description: "Iepazīsti IziPizi sadarbības iespējas un piesaki savu ieceri.",
  },
  robots: { index: true, follow: true },
};

const descriptions = [
  "Izrunāsim piemērotu vietu, pakomāta izveidi un sadarbību tīkla attīstībā.",
  "Pārrunāsim sadarbības modeļus un iespējas iesaistīties konkrēta pakomāta attīstībā.",
  "Pastāsti par vietējām vajadzībām un palīdzi ražotājiem sasniegt pircējus tuvāk mājām.",
];

export default function FranchisePage() {
  return <div className="bg-white">
    <section className="overflow-hidden bg-[#192635] text-white">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.25fr_1fr] lg:items-center">
        <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-300">IziPizi partnerība</p>
          <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">Vietējais kļūst tuvāks.<br /><span className="text-brand-300">Arī ar tavu līdzdalību.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-gray-300 sm:text-lg">Attīstīsim pārtikas pakomātu tīklu kopā — lai Latvijas ražotāji, pircēji un uzņēmēji satiktos tuvāk mājām.</p>
          <div className="mt-8 flex flex-wrap items-center gap-5"><Link className="btn-primary inline-flex items-center gap-2" href={FRANCHISE_REGISTER}>Iepazīsimies <ArrowRight size={18} /></Link><Link className="text-sm font-semibold text-white underline decoration-white/40 underline-offset-4" href={FRANCHISE_CABINET}>Jau ir konts? Uz kabinetu</Link></div>
          <p className="mt-5 text-xs text-gray-400">Sākam ar sarunu. Nosacījumus vienojamies individuāli.</p>
        </div>
        <aside className="rounded-3xl border border-white/10 bg-white/5 p-6 sm:p-8" aria-label="Sadarbības tīkls">
          {[{ icon: Sprout, title: "Vietējie ražotāji", text: "Produkti ar savu stāstu" }, { icon: MapPin, title: "IziPizi pakomāts", text: "Satiksimies tavā pilsētā" }, { icon: Network, title: "Pircēji un kopiena", text: "Ērtāka saņemšana ikdienā" }].map(({ icon: Icon, title, text }, i) => <div key={title} className={`flex gap-4 py-5 ${i < 2 ? "border-b border-white/10" : ""}`}><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-300/10 text-brand-300"><Icon size={22} /></span><div><h2 className="font-bold">{title}</h2><p className="mt-1 text-sm text-gray-400">{text}</p></div></div>)}
          <p className="mt-4 text-sm text-brand-300">Tu vari palīdzēt savienot šos punktus.</p>
        </aside>
      </div>
    </section>
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
      <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Iespējas iesaistīties</p><h2 className="mt-3 text-3xl font-extrabold tracking-tight text-gray-900">Kopīgs mērķis. Dažādi ceļi.</h2>
      <div className="mt-8 grid gap-4 md:grid-cols-3">{FRANCHISE_INTERESTS.map((interest, i) => <article key={interest.value} className="rounded-3xl border border-gray-100 bg-gray-50 p-6"><p className="text-sm font-bold text-brand-700">0{i + 1}</p><h3 className="mt-5 text-xl font-bold text-gray-900">{interest.label}</h3><p className="mt-3 text-sm leading-7 text-gray-600">{descriptions[i]}</p></article>)}</div>
      <p className="mt-6 max-w-4xl text-xs leading-6 text-gray-500">Konkrētie nosacījumi, cenas, nodokļi un dalības apjoms tiek saskaņoti individuāli un nostiprināti līgumā. Prognozes nav garantētas peļņas solījums.</p>
    </section>
    <section className="bg-brand-50"><div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Skaidrs sākums</p><h2 className="mt-3 text-3xl font-extrabold text-gray-900">No ieceres līdz sarunai</h2><p className="mt-4 max-w-md text-sm leading-7 text-gray-600">Nav jāzina visa sistēma uzreiz. Sākam ar tavu interesi un kopā izvērtējam nākamo soli.</p></div><ol className="space-y-6">{[["Izveido kontu vai pieslēdzies", "Izmanto to pašu kontu, ar kuru iepērcies vai pārdod tirgū."], ["Pastāsti par savu ieceri", "Norādi pilsētu, sadarbības virzienu un kontaktinformāciju."], ["Izvērtējam iespējas kopā", "Sazināmies, pārrunājam modeli, pienākumus un individuālos nosacījumus."]].map(([title, text], i) => <li key={title} className="flex gap-4"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-brand-700">{i + 1}</span><div><h3 className="font-bold text-gray-900">{title}</h3><p className="mt-1 text-sm leading-6 text-gray-600">{text}</p></div></li>)}</ol></div></section>
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6"><h2 className="text-3xl font-extrabold text-gray-900">Biežākie jautājumi</h2><div className="mt-7 divide-y divide-gray-100">
      {[["Vai man jāveido vēl viens konts?", "Nē. Esošs pircējs vai ražotājs pieslēdzas ar savu kontu. Partnera pieteikums ir atsevišķs un nemaina esošo lomu."], ["Ko varēšu redzēt kabinetā?", "Šajā posmā — savu pieteikumu, tā statusu un kontaktinformāciju. Līgumi, ieņēmumu pārskati, daļu uzskaite un izmaksas paredzēti vēlākā posmā un pašlaik nav pieejami."], ["Vai pieteikums uzreiz nozīmē partnerību?", "Nē. Pieteikums ir sarunas sākums. Sadarbības iespējas izvērtējam individuāli; konkrētie nosacījumi tiek saskaņoti atsevišķi."]].map(([q, a]) => <details key={q} className="group py-5"><summary className="cursor-pointer font-semibold text-gray-900">{q}</summary><p className="mt-3 max-w-3xl text-sm leading-7 text-gray-600">{a}</p></details>)}
    </div></section>
    <section className="border-t border-gray-100 bg-gray-50"><div className="mx-auto flex max-w-6xl flex-col justify-between gap-8 px-4 py-12 sm:px-6 md:flex-row"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Sazināsimies</p><h2 className="mt-3 text-2xl font-extrabold text-gray-900">Vai tavā pilsētā vajadzīgs IziPizi?</h2><p className="mt-3 max-w-lg text-sm leading-7 text-gray-600">Uzraksti par savu ieceri vai turpini uz partneru reģistrāciju. Nekas netiek iesniegts automātiski.</p><Link className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-brand-700" href={FRANCHISE_REGISTER}>Turpināt <ArrowRight size={16} /></Link></div><Contact /></div></section>
  </div>;
}
