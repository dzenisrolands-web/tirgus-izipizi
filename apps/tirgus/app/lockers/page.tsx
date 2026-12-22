import { Thermometer } from "lucide-react";
import { openLockers as lockers } from "@/lib/locker-policy";
import { LockerCard } from "@/components/locker-card";

export const metadata = {
  alternates: { canonical: "/lockers" },
  openGraph: { url: "https://tirgus.izipizi.lv/lockers" },
  title: "Pārtikas pakomātu vietas",
};

export default function LockersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="text-center">
        <h1 className="text-3xl font-extrabold text-gray-900">Pārtikas pakomātu vietas</h1>
        <p className="mt-3 text-gray-500">
          Latvijas pirmie termoregulatoru pārtikas pakomāti svaigai pārtikai.
          Pieejami {lockers.length} vietās.
        </p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-brand-50 px-4 py-2 text-sm text-brand-700">
          <Thermometer size={16} />
          Temperatūra: +2°C līdz +6°C · Saldēšana: −18°C
        </div>
      </div>

      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {lockers.map(locker => <LockerCard key={locker.id} locker={locker} showProducts headingLevel={2} />)}
      </div>
    </div>
  );
}
