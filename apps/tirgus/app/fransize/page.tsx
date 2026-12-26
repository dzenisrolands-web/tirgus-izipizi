import type { Metadata } from "next";
import { Suspense } from "react";
import { FranchiseOfferView } from "@/components/franchise/offer-view";
import { FranchiseApplicationEntry } from "@/components/franchise/cabinet";
import { franchiseSource } from "@/lib/franchise-attribution";

export const metadata: Metadata = {
  title: "IziPizi franšīze — Klājam Latvijai galdu kopā",
  description: "Pārtikas pakomāta franšīze: sadarbības modeļi, nosacījumi un pieteikums IziPizi partnerībai.",
  alternates: { canonical: "/fransize" },
  openGraph: { url: "https://tirgus.izipizi.lv/fransize", title: "IziPizi franšīze — Klājam Latvijai galdu kopā" },
  robots: { index: true, follow: true },
};

export default async function FranchisePage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const source = franchiseSource((await searchParams)?.no);
  return <FranchiseOfferView source={source} application={<Suspense fallback={<p role="status">Pārbaudām pieteikumu pakalpojuma pieejamību…</p>}><FranchiseApplicationEntry /></Suspense>} />;
}
