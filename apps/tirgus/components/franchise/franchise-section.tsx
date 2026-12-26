import type { ReactNode } from "react";
import Image from "next/image";
import { FRANCHISE_ASSETS, FRANCHISE_OFFER } from "@/lib/franchise-offer";
import { FoodTable, FolkPattern } from "./offer-art";

export function FranchiseSection({ action }: { action: ReactNode }) {
  return (
    <section data-partner-invitation="home" aria-label={FRANCHISE_OFFER.hero.eyebrow} className="min-w-0 bg-[#192635] text-white" style={{ fontFamily: "var(--font-franchise), sans-serif" }}>
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-12 gap-y-7 px-5 pb-10 pt-14 sm:px-7">
        <Image src={FRANCHISE_ASSETS.whiteLogo} alt="IziPizi" width={112} height={130} className="h-auto w-20 shrink-0 sm:w-28" />
        <h2 className="min-w-0 flex-[1_1_290px] text-[38px] font-light leading-[1.1] tracking-[-0.01em] md:text-[46px]">
          {FRANCHISE_OFFER.hero.titleLead} <strong className="font-bold">{FRANCHISE_OFFER.hero.titleStrong}</strong>
        </h2>
        <div className="min-w-0 flex-[1_1_300px]">
          <p className="mb-6 max-w-[500px] text-[17px] leading-relaxed">{FRANCHISE_OFFER.home.description}</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 [&_a]:inline-flex [&_a]:min-h-[52px] [&_a]:max-w-full [&_a]:items-center [&_a]:justify-center [&_a]:rounded-full [&_a]:bg-[#53F3A4] [&_a]:px-7 [&_a]:py-3 [&_a]:text-center [&_a]:font-semibold [&_a]:text-[#192635] [&_a:hover]:bg-[#8af7bf] [&_a:focus-visible]:outline [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-[#53F3A4]">
            {action}
            <span className="text-[15px] text-[#C9D4DF]">{FRANCHISE_OFFER.home.hint}</span>
          </div>
        </div>
      </div>
      <FoodTable />
      <FolkPattern />
    </section>
  );
}
