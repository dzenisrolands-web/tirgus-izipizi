import type { Scope } from "./contract";
import { isRecord } from "./validation";

type Report = { headings: string[]; cents: number[]; integers: number[] };
const report = (headings: string, cents: number[] = [], integers: number[] = []): Report => ({ headings: headings.split("|"), cents, integers });
const REPORTS: Record<string, Report> = {
  partners: report("ID|Kontaktpersona|E-pasts|Veids|Uzņēmums|Reģistrācijas numurs|Statuss|IBAN (pašreizējais)|Bankas versija|Pārbaudītā bankas versija|PVN maksātājs|PVN numurs", [], [8, 9]),
  reservations: report("ID|Numurs|Pakomāts|Partnera ID|Statuss|Daļa (bps)|Neto (EUR)|PVN (EUR)|Kopā (EUR)|Saņemts (EUR)|Līgums|Ārējais rēķins|Termiņš", [6, 7, 8, 9], [5]),
  registry: report("ID|Partnera ID|Pakomāts|Daļa (bps)|Ieguldījums neto (EUR)|Sākums|Beigas|Līgums|Statuss", [4], [3]),
  monthly: report("ID|Pakomāts|Mēnesis|Pilns|Dati līdz|Sūtījumi|Sūtījumu neto (EUR)|Paletes (EUR)|Papildu vietas (EUR)|Citi neto (EUR)|Neto kopā (EUR)", [6, 7, 8, 9, 10], [5]),
  partnerMonthly: report("Pakomāts|Mēnesis|Pilns|Dati līdz|Sūtījumi|Pakomāta neto (EUR)|Partnera uzkrājums (EUR)", [5, 6], [4]),
  payouts: report("ID|Partnera ID|Periods no|Periods līdz|Veids|Statuss|Neto (EUR)|PVN (EUR)|Kopā (EUR)|PVN (bps)|Saņēmējs (fiksēts)|Uzņēmums (fiksēts)|IBAN (fiksēts; tikai adminam)|Samaksas datums|Bankas atsauce|Partnera dokuments|Aprēķina versija", [6, 7, 8], [9]),
};
export function csvCell(value: string | null, trustedNumeric = false): string {
  const text = value ?? "";
  const safe = !trustedNumeric && (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
export function euroDecimal(cents: string): string {
  if (!/^-?\d{1,102}$/.test(cents)) throw new Error("Invalid CSV cents");
  const value = BigInt(cents); const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "-" : ""}${absolute / BigInt(100)},${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
}
export function cabinetCsv(value: unknown, name: string, scope: Scope): string {
  const schema = REPORTS[name === "monthly" && scope === "partner" ? "partnerMonthly" : name];
  if (!schema || !isRecord(value) || value.report !== name || !Array.isArray(value.rows) || value.rows.length > 10000) throw new Error("Invalid report");
  if (name === "partners" && scope !== "admin") throw new Error("Private report");
  const lines = [schema.headings.map(heading => csvCell(heading)).join(";")];
  for (const raw of value.rows) {
    if (!Array.isArray(raw) || raw.length !== schema.headings.length) throw new Error("Invalid report row");
    lines.push(raw.map((cell, index) => {
      if (cell !== null && (typeof cell !== "string" || cell.length > 4096)) throw new Error("Invalid report cell");
      if (name === "payouts" && scope === "partner" && index === 12 && cell !== null) throw new Error("Unexpected bank disclosure");
      if (schema.cents.includes(index)) return csvCell(euroDecimal(cell as string), true);
      if (schema.integers.includes(index) && cell !== null) {
        if (!/^-?\d{1,16}$/.test(cell)) throw new Error("Invalid report integer");
        return csvCell(cell, true);
      }
      return csvCell(cell);
    }).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
