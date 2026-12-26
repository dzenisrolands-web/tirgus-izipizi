"use client";

import Link from "next/link";
import { trackFranchiseClick } from "@/lib/franchise-analytics";
import type { FranchisePlacement } from "@/lib/franchise-attribution";

export function FranchiseTrackedLink({ placement, children, className }: {
  placement: FranchisePlacement; children: React.ReactNode; className?: string;
}) {
  return <Link href="/fransize?no=tirgus" className={className}
    onClick={() => trackFranchiseClick(placement)}>{children}</Link>;
}
