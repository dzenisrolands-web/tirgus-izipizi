import Link from "next/link";
import { MapPin, Clock, ArrowUpRight } from "lucide-react";
import { lockerMapUrl, type Locker } from "@/lib/lockers";
import { LockerImage } from "./locker-image";

export function LockerCard({ locker, showProducts = false, headingLevel = 3 }: {
  locker: Locker; showProducts?: boolean; headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article id={`pakomats-${locker.id}`} data-locker-id={locker.id} data-locker-status={locker.coming_soon ? "coming-soon" : "open"}
      className="flex h-full scroll-mt-24 flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
      <LockerImage locker={locker} />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <MapPin size={16} />
            </span>
            <div>
              <Heading className="text-sm font-bold text-gray-900">{locker.name}</Heading>
              <p className="text-xs text-gray-500">{locker.city}</p>
            </div>
          </div>
          <span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${locker.coming_soon ? "bg-amber-100 text-amber-900" : "bg-green-50 text-green-700"}`}>
            <Clock size={11} />
            {locker.coming_soon ? "Drīzumā" : locker.hours}
          </span>
        </div>
        {locker.coming_soon
          ? <p className="mt-3 text-sm text-gray-600">Precīzu adresi un darba laiku publicēsim pirms atvēršanas. Pasūtījumi vēl nav pieejami.</p>
          : <p className="mt-3 text-sm text-gray-600">{locker.address}{locker.postalCode ? `, ${locker.postalCode}` : ""}</p>}
        {locker.locationNote && <p className="mt-1 text-xs leading-relaxed text-gray-500">{locker.locationNote}</p>}
        {locker.pickup_only && <p className="mt-2 text-xs text-amber-800">Tikai vietēja saņemšana — visiem ražotājiem jānodrošina nodošana šajā vietā.</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3 text-xs font-semibold">
          {!locker.coming_soon && <a href={lockerMapUrl(locker)} target="_blank" rel="noopener noreferrer"
            aria-label={`Atvērt kartē: ${locker.name}`} className="mt-3 inline-flex items-center gap-1 text-brand-700 hover:underline">
            Atvērt kartē <ArrowUpRight size={13} />
          </a>}
          {showProducts && !locker.coming_soon && <Link href="/catalog?delivery=locker" className="mt-3 text-brand-700 hover:underline">Izvēlēties produktus →</Link>}
        </div>
      </div>
    </article>
  );
}
