"use client";

import { usePathname } from "next/navigation";
import { partnerInvitationHref, type PartnerPlacement } from "@/lib/partner-invitation";
import { FRANCHISE_OFFER } from "@/lib/franchise-offer";
import { FranchiseSection } from "./franchise/franchise-section";
import { FranchiseTrackedLink } from "./franchise/tracked-link";

export function PartnerInvitation({ placement }: { placement: Exclude<PartnerPlacement, "header"> }) {
  const href = partnerInvitationHref(usePathname(), placement, process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED !== "false");
  if (!href) return null;
  if (placement === "footer") return <li data-partner-invitation="footer"><FranchiseTrackedLink placement="footer" className="text-sm text-gray-600 hover:text-brand-600 focus-visible:outline focus-visible:outline-2">Kļūsti par pakomāta partneri</FranchiseTrackedLink></li>;
  if (placement === "about") return <FranchiseTrackedLink placement="about" className="font-semibold text-brand-700 underline focus-visible:outline focus-visible:outline-2">Nāc pulkā!</FranchiseTrackedLink>;
  return <FranchiseSection action={<FranchiseTrackedLink placement="home">{FRANCHISE_OFFER.home.action}</FranchiseTrackedLink>} />;
}
