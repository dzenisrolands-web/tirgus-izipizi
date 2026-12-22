"use client";

import { usePathname } from "next/navigation";
import { partnerInvitationHref, type PartnerPlacement } from "@/lib/partner-invitation";

export function PartnerInvitation({ placement }: { placement: PartnerPlacement }) {
  const href = partnerInvitationHref(usePathname(), placement, process.env.NEXT_PUBLIC_PARTNERS_PAGE_ENABLED !== "false");
  if (!href) return null;
  if (placement === "footer") return (
    <li data-partner-invitation="footer">
      <a href={href} className="text-sm text-gray-600 hover:text-brand-600">Franšīzes partneriem</a>
    </li>
  );
  return (
    <aside data-partner-invitation="home" aria-label="IziPizi partnerība"
      className="mx-auto mt-12 flex max-w-7xl flex-col gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="max-w-2xl">
        <h2 className="text-sm font-semibold text-gray-800">Attīstīsim pārtikas pakomātu tīklu kopā</h2>
        <p className="mt-1 text-sm text-gray-600">
          Palīdzi vietējiem ražotājiem nonākt tuvāk pircējiem. Uzzini par IziPizi partnerību savā pilsētā.
        </p>
      </div>
      <a href={href} className="shrink-0 text-sm font-semibold text-gray-700 underline underline-offset-4 hover:text-brand-700">
        Par sadarbību <span aria-hidden="true">→</span>
      </a>
    </aside>
  );
}
