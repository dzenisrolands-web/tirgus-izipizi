"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FRANCHISE_OFFER } from "@/lib/franchise-offer";
import { partnerInvitationHref } from "@/lib/partner-invitation";

export function IziPiziNetworkBar() {
  const showFranchise = partnerInvitationHref(usePathname(), "header", process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED !== "false") !== null;
  return (
    <div data-network-bar className="bg-[#16202b] text-white">
      <div className={`mx-auto max-w-7xl gap-3 px-4 py-1.5 sm:px-6 lg:px-8 ${showFranchise ? "grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center md:grid-cols-[1fr_auto_1fr]" : "flex justify-center"}`}>
        <a
          href="https://www.izipizi.lv/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Pārtikas sūtījumi caur izipizi.lv tīklu"
          className={`group flex min-w-0 items-center justify-center gap-2 rounded text-white transition hover:bg-[#1d2a39] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 ${showFranchise ? "md:col-start-2" : ""}`}
        >
          <span className="text-[11px] text-white/80 sm:text-xs">Pārtikas sūtījumi?</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/izipizi-logo.png"
            alt="izipizi.lv"
            className="h-7 w-auto shrink-0 sm:h-8"
            loading="lazy"
            decoding="async"
          />
          <span className="text-white/50 transition group-hover:text-white/80">↗</span>
        </a>
        {showFranchise && <Link href="/fransize?no=tirgus" data-partner-invitation="header"
          className="inline-flex min-h-10 max-w-[15rem] items-center justify-center justify-self-end rounded-full bg-brand-400 px-3 py-2 text-center text-[11px] font-semibold leading-tight text-[#192635] transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-xs md:col-start-3">
          {FRANCHISE_OFFER.home.hint}
        </Link>}
      </div>
    </div>
  );
}
