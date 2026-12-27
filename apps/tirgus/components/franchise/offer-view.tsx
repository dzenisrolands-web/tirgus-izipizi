import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { withFranchiseSource, type FranchiseSource } from "@/lib/franchise-attribution";
import {
  FRANCHISE_ASSETS,
  FRANCHISE_OFFER,
  franchiseOfferCounts,
  franchiseOfferLocations,
} from "@/lib/franchise-offer";
import { FoodTable, FolkPattern } from "./offer-art";
import { CabinetAvailabilityNotice, PublishedFranchiseCatalog } from "./published-catalog";

const container = "mx-auto w-full max-w-[1200px] px-5 sm:px-7";
const sectionSpace = "py-12 md:py-[72px]";
const heading = "text-balance text-3xl font-light leading-[1.15] tracking-[-0.01em] md:text-[38px]";
const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#8A2BE2]";
const darkFocus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#53F3A4]";
const pill = `inline-flex min-h-[52px] max-w-full items-center justify-center rounded-full px-7 py-3 text-center text-base font-semibold transition-colors ${darkFocus}`;

function Heading({ lead, strong }: { lead: string; strong: string }) {
  return <h2 className={heading}>{lead} <strong className="font-bold">{strong}</strong></h2>;
}

function Checklist({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-4">
      {items.map(item => (
        <li key={item} className="flex gap-3 text-[17px] leading-relaxed">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="mt-0.5 h-6 w-6 shrink-0 text-[#8A2BE2]" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="m4 12.5 5.5 5.5L20 7" />
          </svg>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function FranchiseOfferView({ application, source = null }: { application: ReactNode; source?: FranchiseSource }) {
  const offer = FRANCHISE_OFFER;

  return (
    <div className="min-w-0 bg-white text-[#192635]" style={{ fontFamily: "var(--font-franchise), sans-serif" }}>
      <section className="bg-[#192635] text-white" aria-label={offer.hero.eyebrow}>
        <div className={`${container} grid items-center gap-8 pb-10 pt-10 md:grid-cols-2 md:gap-14 md:pb-12 md:pt-12`}>
          <div className="min-w-0">
            <h1 className="mb-5 text-[42px] font-light leading-[1.06] tracking-[-0.02em] lg:text-[56px]">
              {offer.hero.titleLead} <strong className="font-bold">{offer.hero.titleStrong}</strong>
            </h1>
            <p className="max-w-[520px] text-lg leading-relaxed">{offer.hero.description}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#pieteikties" className={`${pill} bg-[#53F3A4] text-[#192635] hover:bg-[#8af7bf]`}>{offer.home.action}</a>
              <a href="#vietas" className={`${pill} border-2 border-white hover:bg-white/10`}>Pakomātu vietas</a>
            </div>
            <Link href={withFranchiseSource("/fransize/kabinets", source)} className={`mt-5 inline-flex min-h-11 items-center text-sm text-[#C9D4DF] underline underline-offset-4 hover:text-white ${darkFocus}`}>Uz partneru kabinetu →</Link>
          </div>
          <div className="relative h-[300px] min-w-0 overflow-hidden rounded-3xl sm:h-[360px] lg:h-[440px]">
            <Image src={FRANCHISE_ASSETS.marupe} alt="IziPizi pārtikas pakomāts Mārupē ziemas saulē" fill priority sizes="(min-width: 1200px) 544px, (min-width: 768px) 48vw, 100vw" className="object-cover object-[50%_78%]" />
          </div>
        </div>
        <FoodTable />
      </section>
      <FolkPattern />

      <section className={`${container} pb-12 pt-8 md:pb-[72px]`}>
        <dl className="mb-12 grid grid-cols-2 gap-7 border-b border-[#DCE4EB] pb-10 lg:grid-cols-4">
          <div>
            <dt className="text-base text-[#45566A]">vietas jau strādā</dt>
            <dd className="mt-1 text-4xl font-bold md:text-[44px]">{franchiseOfferCounts.open}</dd>
          </div>
          <div>
            <dt className="text-base text-[#45566A]">pakomāti drīzumā</dt>
            <dd className="mt-1 text-4xl font-bold md:text-[44px]">{franchiseOfferCounts.upcoming}</dd>
          </div>
          <div><dt className="text-base text-[#45566A]">{offer.agreement.durationLabel}</dt><dd className="mt-1 text-3xl font-bold">{offer.agreement.duration}</dd></div>
          <div><dt className="text-base text-[#45566A]">{offer.agreement.payoutLabel}</dt><dd className="mt-1 text-3xl font-bold">{offer.agreement.payoutFrequency}</dd></div>
        </dl>
        <Heading lead={offer.models.headingLead} strong={offer.models.headingStrong} />
        <p className="mb-7 mt-4 max-w-[700px] text-lg leading-relaxed text-[#45566A]">{offer.models.description}</p>
        <div className="grid gap-5 md:grid-cols-2">
          {offer.models.items.map((model, index) => (
            <article key={model.title} className={`min-w-0 rounded-3xl p-6 md:p-8 ${index === 0 ? "bg-[#192635] text-white" : "bg-[#53F3A4]"}`}>
              <h3 className="mb-5 text-2xl font-bold">{model.title}</h3>
              <p className={`text-[40px] font-bold leading-tight md:text-[46px] ${index === 0 ? "text-[#53F3A4]" : ""}`}>{model.amount}</p>
              <p className={`mb-5 text-base ${index === 0 ? "text-[#C9D4DF]" : ""}`}>{model.tax}</p>
              <p className="text-lg leading-relaxed">{model.description}</p>
            </article>
          ))}
        </div>
        <p className="mt-5 rounded-2xl border border-[#DCE4EB] p-5 text-base leading-relaxed text-[#45566A]">{offer.availabilityNotice}</p>
      </section>

      <section className="bg-[#EEF3F7]">
        <div className={`${container} ${sectionSpace}`}>
          <Heading lead={offer.responsibilities.headingLead} strong={offer.responsibilities.headingStrong} />
          <div className="mt-8 grid gap-9 md:grid-cols-2 md:gap-16">
            <div>
              <h3 className="mb-5 text-[22px] font-bold">Tavs ieguldījums</h3>
              <Checklist items={offer.responsibilities.yours} />
            </div>
            <div>
              <h3 className="mb-5 text-[22px] font-bold">Mūsu darbs</h3>
              <Checklist items={offer.responsibilities.ours} />
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#192635] text-white" aria-describedby="franchise-planned-rates">
        <div className={`${container} ${sectionSpace}`}>
          <p className="mb-4 text-sm font-semibold uppercase tracking-wide text-[#53F3A4]">Plānotie 2027. gada piemēri</p>
          <Heading lead={offer.earnings.headingLead} strong={offer.earnings.headingStrong} />
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {offer.earnings.items.map(item => (
              <article key={item.description} className="min-w-0 rounded-[22px] bg-[#26364A] p-6 md:p-7">
                <h3 className="text-[42px] font-bold leading-tight text-[#53F3A4]">{item.amount}</h3>
                <p className="mb-4 mt-1 text-sm text-[#C9D4DF]">{item.tax}</p>
                <p className="text-[17px] leading-relaxed">{item.description}</p>
              </article>
            ))}
          </div>
          <p id="franchise-planned-rates" className="mt-6 max-w-[850px] text-base leading-relaxed text-[#C9D4DF]">{offer.earnings.note}</p>
        </div>
      </section>

      <section id="vietas" className="scroll-mt-24 bg-[#EEF3F7]">
        <div className={`${container} ${sectionSpace}`}>
          <Heading lead="Pakomātu vietas" strong="pie galda" />
          <p className="mt-5 max-w-[900px] text-base leading-relaxed text-[#45566A]">{offer.availabilityNotice}</p>
          <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {franchiseOfferLocations.map(location => (
              <li key={location.id} className="min-w-0 rounded-[18px] bg-white p-5 md:p-6">
                <span className={`mb-4 inline-block rounded-md px-3 py-1 text-sm font-semibold ${location.comingSoon ? "bg-[#7A1FD0] text-white" : "bg-[#C9FBE1]"}`}>{location.comingSoon ? "Drīzumā" : "Strādā"}</span>
                <h3 className="text-xl font-bold leading-tight">{location.name}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#45566A]">{location.address}</p>
              </li>
            ))}
          </ul>
          <PublishedFranchiseCatalog />
          <div className="mt-10 grid overflow-hidden rounded-3xl bg-white md:grid-cols-2">
            <div className="relative h-[280px] min-w-0 md:h-auto md:min-h-[380px]">
              <Image src={FRANCHISE_ASSETS.neste} alt="IziPizi pārtikas pakomāts pie degvielas uzpildes stacijas" fill sizes="(min-width: 1200px) 572px, (min-width: 768px) 50vw, 100vw" className="object-cover object-[50%_78%]" />
            </div>
            <div className="min-w-0 p-6 md:p-9">
              <h3 className="text-[28px] font-bold leading-tight">{offer.newLocation.title}</h3>
              <p className="mb-5 mt-4 text-[17px] leading-relaxed">{offer.newLocation.description}</p>
              <Checklist items={offer.newLocation.requirements} />
            </div>
          </div>
        </div>
      </section>

      <section className={`${container} ${sectionSpace}`}>
        <Heading lead="No sarunas" strong="līdz pirmajam sūtījumam" />
        <ol className="mt-8 grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
          {offer.steps.map((step, index) => (
            <li key={step.title} className="flex min-w-0 gap-4">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#53F3A4] text-xl font-bold">{index + 1}</span>
              <div className="min-w-0">
                <h3 className="mb-2 mt-2 text-xl font-bold leading-tight">{step.title}</h3>
                <p className="text-base leading-relaxed text-[#45566A]">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="pieteikties" className="scroll-mt-24 bg-gradient-to-r from-[#AD47FF] to-[#53F3A4]">
        <div className={`${container} ${sectionSpace}`}>
          <div className="grid overflow-hidden rounded-3xl bg-[#192635] text-white md:grid-cols-2">
            <div className="relative h-[340px] min-w-0 md:h-auto md:min-h-[600px]">
              <Image src={FRANCHISE_ASSETS.rolands} alt="Rolands Dzenis pie IziPizi pakomāta" fill sizes="(min-width: 1200px) 572px, (min-width: 768px) 50vw, 100vw" className="object-cover object-[50%_48%]" />
            </div>
            <div className="min-w-0 p-6 sm:p-8">
              <Heading lead={offer.contact.headingLead} strong={offer.contact.headingStrong} />
              <p className="mt-4 text-[17px] leading-relaxed">{offer.contact.description}</p>
              <address className="mb-6 mt-3 flex flex-col items-start gap-1 text-base not-italic leading-relaxed">
                <span className="font-semibold">{offer.contact.name}</span>
                <a href={offer.contact.phoneHref} className={`inline-flex min-h-11 items-center text-[#53F3A4] underline underline-offset-4 ${darkFocus}`}>{offer.contact.phone}</a>
                <a href={`mailto:${offer.contact.email}`} className={`inline-flex min-h-11 max-w-full items-center break-all text-[#53F3A4] underline underline-offset-4 ${darkFocus}`}>{offer.contact.email}</a>
              </address>
              <div className="min-w-0 rounded-2xl bg-white p-4 text-[#192635] sm:p-5">{application}</div>
              <Link href={withFranchiseSource("/fransize/login", source)} className={`mt-5 inline-flex min-h-11 items-center text-sm text-[#C9D4DF] underline underline-offset-4 hover:text-white ${darkFocus}`}>Jau ir tirgus konts? Pieslēdzies</Link>
            </div>
          </div>
        </div>
      </section>

      <section className={`${container} py-10`} aria-label="Svarīga informācija partneriem">
        <div className="rounded-2xl border border-[#DCE4EB] bg-[#EEF3F7] p-5 sm:p-7">
          <h2 className="text-xl font-bold">Par piedāvājumu un partneru kabinetu</h2>
          <p className="mt-3 text-base leading-relaxed text-[#45566A]"><CabinetAvailabilityNotice fallback={offer.portalNotice} /></p>
          <Link href={withFranchiseSource("/fransize/kabinets", source)} className={`mt-4 inline-flex min-h-11 items-center font-semibold text-[#651AAC] underline underline-offset-4 ${focus}`}>Skatīt savu pieteikumu un tā statusu →</Link>
        </div>
        <p className="mt-6 text-sm leading-relaxed text-[#45566A]">{offer.legal}</p>
      </section>
    </div>
  );
}
