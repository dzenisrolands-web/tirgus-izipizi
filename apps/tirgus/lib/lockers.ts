import locations from "./locker-locations.json";

/** Only add operator-approved originals, stored locally, for this exact site. */
export type LockerPhoto = {
  src: string;
  alt: string;
  credit: string;
  sourceUrl: string;
};

export type Locker = {
  id: string;
  name: string;
  address: string;
  city: string;
  hours: string;
  pickup_only?: boolean;
  coming_soon?: boolean;
  opening_label?: string;
  postalCode?: string;
  locationNote?: string;
  informationSource?: string;
  verifiedOn?: string;
  photo?: LockerPhoto;
};

/** Keep historical IDs: saved orders and seller profiles refer to them. */
export const lockers: Locker[] = locations;

export function lockerMapUrl(locker: Locker): string {
  const query = [locker.address, locker.city, locker.postalCode, "Latvija"].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}`;
}

/** Do not hotlink Google user photos or accept an uncredited/remote asset. */
export function approvedLockerPhoto(photo: LockerPhoto | undefined): LockerPhoto | undefined {
  if (!photo || typeof photo.src !== "string" || typeof photo.alt !== "string"
    || typeof photo.credit !== "string" || typeof photo.sourceUrl !== "string"
    || !/^\/images\/lockers\/[a-zA-Z0-9/_-]+\.(?:avif|webp|png|jpe?g)$/.test(photo.src)
    || !photo.alt.trim() || !photo.credit.trim()) return undefined;
  try {
    const source = new URL(photo.sourceUrl);
    return source.protocol === "https:" && !source.username && !source.password ? photo : undefined;
  } catch {
    return undefined;
  }
}
