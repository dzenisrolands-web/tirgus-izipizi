export const MAX_CENTS = BigInt("9000000000000");

/** Parse decimal euros without routing money through IEEE-754 numbers. */
export function parseEuros(value: string): string {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Ievadiet summu eiro ar ne vairāk kā divām zīmēm aiz komata.");
  const cents = BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"));
  if (cents > MAX_CENTS) throw new Error("Summa pārsniedz atļautos 90 000 000 000,00 €.");
  return cents.toString();
}

export function money(value: string | null | undefined): string {
  if (value == null || !/^-?\d+$/.test(value)) return "Nav datu";
  const amount = BigInt(value);
  const absolute = amount < BigInt(0) ? -amount : amount;
  const euros = (absolute / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return `${amount < BigInt(0) ? "−" : ""}${euros},${(absolute % BigInt(100)).toString().padStart(2, "0")} €`;
}

export function percent(bps: number): string {
  if (!Number.isSafeInteger(bps)) return "Nav datu";
  const amount = BigInt(bps);
  return `${amount / BigInt(100)},${(amount % BigInt(100)).toString().padStart(2, "0")} %`;
}

export function parsePercent(value: string): number {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Daļai jābūt procentiem ar ne vairāk kā divām zīmēm aiz komata.");
  const bps = BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"));
  if (bps < BigInt(1) || bps > BigInt(10000)) throw new Error("Daļai jābūt no 0,01 % līdz 100,00 %.");
  return Number(bps);
}

export function reservationQuote(price: string, shareBps: number, vatBps: number) {
  const net = (BigInt(price) * BigInt(shareBps) + BigInt(50)) / BigInt(100);
  const vat = (net * BigInt(vatBps) + BigInt(5000)) / BigInt(10000);
  if (net < BigInt(0) || vat < BigInt(0) || net + vat > MAX_CENTS) throw new Error("Rezervācijas summa pārsniedz atļauto robežu.");
  return { net: net.toString(), vat: vat.toString(), gross: (net + vat).toString() };
}

export function date(value: string | null | undefined): string {
  if (!value) return "Nav norādīts";
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("lv-LV", value.length > 10
    ? { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Riga" }
    : { dateStyle: "medium", timeZone: "Europe/Riga" }).format(parsed);
}

export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : "Darbība neizdevās. Mēģiniet vēlreiz.";
  const code = error && typeof error === "object" ? (error as { status?: unknown; code?: unknown }) : null;
  const conflict = code?.status === 409 || code?.code === "409" || code?.code === "revision_conflict" || /409|revision|conflict/i.test(text);
  return `${text}${conflict ? " Dati ir mainījušies. Pārlādējiet lapu, pārbaudiet aktuālo versiju un atkārtojiet darbību." : ""}`;
}
