import { Suspense } from "react";
import type { Metadata } from "next";
import { FranchiseLogin } from "@/components/franchise/login";

export const metadata: Metadata = { title: "Partneru ieeja", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() {
  return <Suspense><FranchiseLogin /></Suspense>;
}
