import type { MoneyCents, ShareBps } from "./cabinet-contract";

export function formatMoneyCents(value: MoneyCents | null): string {
  if (value === null) return "Nav datu";
  if (typeof value !== "string" || !/^-?\d+$/.test(value)) throw new RangeError("Invalid decimal cents");
  const cents = BigInt(value);
  const negative = cents < BigInt(0);
  const absolute = negative ? -cents : cents;
  const whole = (absolute / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  const fraction = (absolute % BigInt(100)).toString().padStart(2, "0");
  return `${negative ? "−" : ""}${whole},${fraction}\u00a0€`;
}

export function formatShareBps(value: ShareBps | null): string {
  if (value === null) return "Nav datu";
  if (!Number.isInteger(value) || value < 0 || value > 10000) throw new RangeError("Invalid share basis points");
  const fraction = value % 100;
  return `${Math.floor(value / 100)}${fraction ? `,${String(fraction).padStart(2, "0").replace(/0$/, "")}` : ""}\u00a0%`;
}
