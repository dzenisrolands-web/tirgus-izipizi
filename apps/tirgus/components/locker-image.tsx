"use client";

import { useState } from "react";
import Image from "next/image";
import { Package } from "lucide-react";
import { approvedLockerPhoto, type Locker } from "@/lib/lockers";

export function LockerImage({ locker }: { locker: Locker }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photo = approvedLockerPhoto(locker.photo);
  if (!photo || failedSrc === photo.src) {
    return (
      <div data-locker-image="placeholder" className="flex aspect-[5/3] w-full items-center justify-between gap-4 bg-gradient-to-br from-brand-50 via-white to-purple-50 px-5">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-brand-700">IziPizi</p>
          <p className="mt-1 text-sm font-semibold text-gray-800">{locker.city}</p>
          <p className="mt-1 text-[11px] text-gray-500">Vietas foto vēl nav pievienots</p>
        </div>
        <Package aria-hidden="true" size={44} strokeWidth={1.25} className="shrink-0 text-brand-500/60" />
      </div>
    );
  }
  return (
    <figure data-locker-image={photo.illustrative ? "illustration" : "photo"}>
      <div className="relative aspect-[5/3] w-full overflow-hidden bg-gray-50">
        <Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
          className={photo.fitContain ? "object-contain" : "object-cover"} style={{ objectPosition: photo.objectPosition ?? "center" }}
          onError={() => setFailedSrc(photo.src)} />
      </div>
      <figcaption className="px-4 py-1 text-[10px] text-gray-500">
        {photo.illustrative ? "Ilustratīvs attēls · " : ""}Avots:{" "}
        <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{photo.credit}</a>
      </figcaption>
    </figure>
  );
}
