/** Server-only opt-in for a non-authenticated, synthetic design preview. */
export function cabinetFoundationPreviewEnabled(): boolean {
  return process.env.IZIPIZI_CABINET_FOUNDATION_PREVIEW === "true";
}

export const CABINET_FOUNDATION_NOTICE = "Demonstrācija — izdomāti parauga dati. Autentifikācija, saglabāšana, rezervācijas un maksājumi nav pieslēgti.";
export const CABINET_FOUNDATION_BLOCKER = "Šī ir pamata struktūra, ne aktīvs partneru portāls. Īstās darbības būs pieejamas tikai pēc datu modeļa, piekļuves un migrāciju atsevišķas apstiprināšanas.";
