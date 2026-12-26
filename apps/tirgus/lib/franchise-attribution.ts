export type FranchiseSource = "tirgus" | null;
export type FranchisePlacement = "home" | "footer" | "about";

export function franchiseSource(value: unknown): FranchiseSource {
  return value === "tirgus" ? "tirgus" : null;
}

/** Only use with the fixed native franchise route constants, never untrusted next URLs. */
export function withFranchiseSource(path: string, source: FranchiseSource): string {
  return source === "tirgus" ? `${path}?no=tirgus` : path;
}
