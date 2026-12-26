import type { MoneyCents, ShareBps } from "../cabinet-contract";

const ZERO = BigInt(0);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);
const TEN_THOUSAND = BigInt(10000);

/**
 * Pure foundation arithmetic only: no financial side effects, payout engine,
 * generated contract end dates, or investment payback policy.
 *
 * Inputs are bounded to 100 whole-euro digits / 102 decimal-cent digits.
 * Decimal parsing is exact (at most two fractional digits), never floating point.
 */
export function parseEuroToCents(value: string): MoneyCents {
  if (typeof value !== "string" || !/^-?\d{1,100}(?:[.,]\d{1,2})?(?![\s\S])/.test(value)) {
    throw new RangeError("Expected euros with 1–100 whole digits and at most two decimal digits");
  }
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = unsigned.split(/[.,]/);
  const cents = BigInt(whole) * HUNDRED + BigInt(fraction.padEnd(2, "0"));
  return (negative ? -cents : cents).toString();
}

/** Percent input is exact to 0.01%; no rounding of over-precise shares. */
export function parseSharePercentToBps(value: string): ShareBps {
  if (typeof value !== "string" || !/^\d{1,3}(?:[.,]\d{1,2})?(?![\s\S])/.test(value)) {
    throw new RangeError("Expected a percentage from 0 to 100 with at most two decimal digits");
  }
  const [whole, fraction = ""] = value.split(/[.,]/);
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  validateShare(bps);
  return bps;
}

function validateShare(value: ShareBps): void {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 10000) {
    throw new RangeError("Expected integer share basis points from 0 to 10000");
  }
}

function centsInteger(value: MoneyCents): bigint {
  if (typeof value !== "string" || !/^-?\d{1,102}(?![\s\S])/.test(value)) {
    throw new RangeError("Expected decimal cents with 1–102 digits");
  }
  return BigInt(value);
}

/** Round a signed fraction once; exact halves round away from zero. */
function roundedCents(numerator: bigint, denominator: bigint): MoneyCents {
  const magnitude = numerator < ZERO ? -numerator : numerator;
  const rounded = magnitude / denominator
    + ((magnitude % denominator) * TWO >= denominator ? BigInt(1) : ZERO);
  return (numerator < ZERO ? -rounded : rounded).toString();
}

/** A price quoted per 1% uses a denominator of 100 basis points, not 10000. */
export function priceForShareCents(pricePerPercentCents: MoneyCents, shareBps: ShareBps): MoneyCents {
  const price = centsInteger(pricePerPercentCents);
  validateShare(shareBps);
  return roundedCents(price * BigInt(shareBps), HUNDRED);
}

export function applyShareCents(revenueCents: MoneyCents, shareBps: ShareBps): MoneyCents {
  const revenue = centsInteger(revenueCents);
  validateShare(shareBps);
  return roundedCents(revenue * BigInt(shareBps), TEN_THOUSAND);
}

type CalendarDate = { iso: string; year: number; month: number; day: number };

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function calendarDate(value: string): CalendarDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?![\s\S])/.test(value)) {
    throw new RangeError("Expected a date-only YYYY-MM-DD calendar date");
  }
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError("Invalid calendar date");
  }
  return { iso: value, year, month, day };
}

/**
 * Apply share × inclusive active days / actual days in the specified month.
 * Dates are UTC calendar dates, never local-time instants. A null end is open;
 * missing/invalid inputs throw even when the eventual overlap would be empty.
 * Rounding happens only once after combining both proportions.
 */
export function proratedShareCents(
  revenueCents: MoneyCents,
  shareBps: ShareBps,
  monthYYYYMM: string,
  startISO: string,
  endISO: string | null,
): MoneyCents {
  const revenue = centsInteger(revenueCents);
  validateShare(shareBps);
  if (typeof monthYYYYMM !== "string" || !/^\d{4}-\d{2}(?![\s\S])/.test(monthYYYYMM)) {
    throw new RangeError("Expected a YYYY-MM calendar month");
  }
  const monthStart = calendarDate(`${monthYYYYMM}-01`);
  const monthDays = daysInMonth(monthStart.year, monthStart.month);
  const monthEnd = `${monthYYYYMM}-${String(monthDays).padStart(2, "0")}`;
  const start = calendarDate(startISO);
  const end = endISO === null ? null : calendarDate(endISO);
  if (end && end.iso < start.iso) throw new RangeError("Contract end precedes start");

  const overlapStart = start.iso > monthStart.iso ? start.iso : monthStart.iso;
  const overlapEnd = end && end.iso < monthEnd ? end.iso : monthEnd;
  if (overlapStart > overlapEnd) return "0";
  const activeDays = Number(overlapEnd.slice(8)) - Number(overlapStart.slice(8)) + 1;
  return roundedCents(
    revenue * BigInt(shareBps) * BigInt(activeDays),
    TEN_THOUSAND * BigInt(monthDays),
  );
}
