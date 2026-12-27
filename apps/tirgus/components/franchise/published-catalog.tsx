"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useNativeCabinetReadiness } from "./shared";
type Offer = { id: string; name: string; city: string; availableBps: number; minShareBps: number; pricePerPercentCents: string };
export function CabinetAvailabilityNotice({ fallback }: { fallback: string }) {
  const ready = useNativeCabinetReadiness();
  return <>{ready ? "Pieteikums un finanšu sadaļas ir pieejamas partneru kabinetā. Līgumi, faktiskie ieņēmumi un izmaksas redzami tikai ar attiecīgo apstiprinājumu, identitātes un NDA pārbaudi. Scenāriji nav garantēti ienākumi." : fallback}</>;
}
function percent(bps: number) { return `${Math.floor(bps / 100)},${String(bps % 100).padStart(2, "0")} %`; }
function money(cents: string) {
  const value = BigInt(cents);
  return `${value / BigInt(100)},${(value % BigInt(100)).toString().padStart(2, "0")} €`;
}
export function PublishedFranchiseCatalog() {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/fransize/cabinet/catalog", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!controller.signal.aborted && response.ok && data.ok === true && Array.isArray(data.catalog)) setOffers(data.catalog);
      }).catch(() => { /* No fictional stock fallback. */ });
    return () => controller.abort();
  }, []);
  return <section className="mt-8 rounded-2xl border border-[#DCE4EB] bg-white p-5 sm:p-7" aria-labelledby="published-shares">
    <h3 id="published-shares" className="text-xl font-bold">Publicētie daļu piedāvājumi</h3>
    {offers === null ? <p className="mt-3 text-sm leading-6 text-[#45566A]">Pārdošanas atlikumi pašlaik nav publicēti vai nav pieejami. Vietu saraksts nenozīmē, ka visas daļas ir brīvas. Par pieejamību sazinies ar mums.</p>
      : offers.length === 0 ? <p className="mt-3 text-sm text-[#45566A]">Publicētu daļu piedāvājumu šobrīd nav.</p>
        : <ul className="mt-4 grid gap-4 sm:grid-cols-2">{offers.map(offer => <li key={offer.id} className="rounded-xl bg-[#EEF3F7] p-4">
          <h4 className="font-bold">{offer.name}</h4><p className="mt-1 text-sm">{offer.city}</p>
          <p className="mt-3 text-sm">Pieejams: <strong>{percent(offer.availableBps)}</strong></p>
          <p className="text-sm">Cena par 1 %: {money(offer.pricePerPercentCents)} bez PVN.</p>
          <p className="text-xs text-[#45566A]">Minimālā daļa: {percent(offer.minShareBps)} vai viss mazākais atlikums. Atlikumu atkārtoti pārbauda rezervācijas darījumā.</p>
        </li>)}</ul>}
    <Link href="/fransize/kabinets/dalas" className="mt-4 inline-flex min-h-11 items-center font-semibold text-[#651AAC] underline underline-offset-4">Atvērt partnera kabinetu →</Link>
  </section>;
}
