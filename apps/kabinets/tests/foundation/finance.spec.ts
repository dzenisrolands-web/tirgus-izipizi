import { expect, test } from "@playwright/test";
import {
  applyShareCents,
  parseEuroToCents,
  parseSharePercentToBps,
  priceForShareCents,
  proratedShareCents,
} from "../../lib/finance";

test.describe("exact decimal euro parsing", () => {
  const cases = [
    ["0", "0"], ["0.01", "1"], ["0,01", "1"], ["12.3", "1230"],
    ["-12,34", "-1234"], ["-0.00", "0"], ["0001.20", "120"],
    ["9007199254740993.01", "900719925474099301"],
    ["9".repeat(100) + ".99", "9".repeat(102)],
  ];
  for (const [input, expected] of cases) {
    test(`${input} -> ${expected} cents`, () => {
      expect(parseEuroToCents(input)).toBe(expected);
    });
  }

  test("rejects malformed, missing, unbounded, and non-string money", () => {
    const invalid: unknown[] = [
      null, undefined, 0, 0.01, NaN, Infinity, "", " ", " 1", "1 ", ".01",
      "1.", "1,", "+1", "1.001", "1,001", "1,2.3", "1e3", "NaN", "Infinity",
      "1_000", "1 000", "--1", "1\n", "9".repeat(101),
    ];
    for (const value of invalid) {
      expect(() => parseEuroToCents(value as string), String(value)).toThrow(RangeError);
    }
  });
});

test.describe("integer share basis points", () => {
  test("parses decimal percentages exactly", () => {
    expect(parseSharePercentToBps("18.25")).toBe(1825);
    expect(parseSharePercentToBps("18,25")).toBe(1825);
    expect(parseSharePercentToBps("0.01")).toBe(1);
    expect(parseSharePercentToBps("0")).toBe(0);
    expect(parseSharePercentToBps("100.00")).toBe(10000);
  });

  test("rejects percentages outside exact bounded decimal format", () => {
    for (const value of [null, undefined, 18.25, "", "-1", "100.01", "101", "1e1", "18.255", "NaN", " 1", "1\n"]) {
      expect(() => parseSharePercentToBps(value as string)).toThrow(RangeError);
    }
  });
});

test.describe("signed exact share arithmetic", () => {
  test("400 EUR per 1% costs 7300 EUR for 18.25%", () => {
    expect(priceForShareCents("40000", 1825)).toBe("730000");
    expect(applyShareCents("40000", 1825)).toBe("7300");
  });

  test("preserves huge integer amounts beyond Number.MAX_SAFE_INTEGER", () => {
    expect(applyShareCents("900719925474099301", 10000)).toBe("900719925474099301");
    expect(applyShareCents("900719925474099301", 5000)).toBe("450359962737049651");
    expect(priceForShareCents("900719925474099301", 100)).toBe("900719925474099301");
  });

  test("rounds half-up by magnitude including negative corrections", () => {
    expect(applyShareCents("1", 5000)).toBe("1");
    expect(applyShareCents("-1", 5000)).toBe("-1");
    expect(applyShareCents("1", 4999)).toBe("0");
    expect(applyShareCents("-1", 4999)).toBe("0");
    expect(priceForShareCents("1", 50)).toBe("1");
    expect(priceForShareCents("-1", 50)).toBe("-1");
    expect(priceForShareCents("-3", 50)).toBe("-2");
  });

  test("handles known zero and full shares without losing validation", () => {
    expect(applyShareCents("0", 1825)).toBe("0");
    expect(applyShareCents("-42", 0)).toBe("0");
    expect(applyShareCents("42", 10000)).toBe("42");
    expect(priceForShareCents("40000", 0)).toBe("0");
    expect(priceForShareCents("40000", 10000)).toBe("4000000");
  });

  test("rejects malformed cents and non-integer/out-of-range shares", () => {
    for (const fn of [applyShareCents, priceForShareCents]) {
      for (const cents of [null, undefined, 0, "", "1.00", "1e2", "NaN", "1\n", "9".repeat(103)]) {
        expect(() => fn(cents as string, 0)).toThrow(RangeError);
      }
      for (const share of [null, undefined, "1825", -1, 10001, 0.5, NaN, Infinity]) {
        expect(() => fn("0", share as number)).toThrow(RangeError);
      }
    }
  });
});

test.describe("inclusive UTC calendar proration", () => {
  test("uses actual leap-February day count", () => {
    expect(proratedShareCents("290000", 10000, "2024-02", "2024-02-01", "2024-02-29")).toBe("290000");
    expect(proratedShareCents("290000", 10000, "2024-02", "2024-02-29", "2024-02-29")).toBe("10000");
    expect(proratedShareCents("280000", 10000, "2025-02", "2025-02-28", "2025-02-28")).toBe("10000");
    expect(proratedShareCents("290000", 10000, "2000-02", "2000-02-29", null)).toBe("10000");
  });

  test("includes exact first and last day boundaries", () => {
    expect(proratedShareCents("3100", 10000, "2026-01", "2026-01-01", "2026-01-01")).toBe("100");
    expect(proratedShareCents("3100", 10000, "2026-01", "2026-01-31", "2026-01-31")).toBe("100");
    expect(proratedShareCents("3100", 10000, "2026-01", "2025-12-01", "2026-01-01")).toBe("100");
    expect(proratedShareCents("3100", 10000, "2026-01", "2026-01-31", "2026-02-28")).toBe("100");
  });

  test("combines partial-month proportion and share before rounding once", () => {
    expect(proratedShareCents("310000", 1825, "2026-01", "2026-01-16", "2026-01-31")).toBe("29200");
    expect(proratedShareCents("1", 5000, "2026-04", "2026-04-01", "2026-04-15")).toBe("0");
    expect(proratedShareCents("1", 10000, "2026-04", "2026-04-01", "2026-04-15")).toBe("1");
    expect(proratedShareCents("-1", 10000, "2026-04", "2026-04-01", "2026-04-15")).toBe("-1");
  });

  test("supports open ends and contracts spanning the whole month", () => {
    expect(proratedShareCents("900719925474099301", 10000, "2026-12", "2025-01-01", null)).toBe("900719925474099301");
    expect(proratedShareCents("10000", 1825, "2026-12", "2025-01-01", "2027-12-31")).toBe("1825");
    expect(proratedShareCents("3100", 10000, "0001-01", "0001-01-01", null)).toBe("3100");
  });

  test("returns exact zero only for known empty overlap", () => {
    expect(proratedShareCents("3100", 10000, "2026-01", "2026-02-01", null)).toBe("0");
    expect(proratedShareCents("3100", 10000, "2026-01", "2025-01-01", "2025-12-31")).toBe("0");
    expect(proratedShareCents("0", 0, "2026-01", "2026-01-01", null)).toBe("0");
  });

  test("rejects invalid calendar dates without normalization", () => {
    for (const date of [null, undefined, "", "2026-2-01", "2026-02-29", "1900-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "2026-01-00", "0000-01-01", "2026-01-01T00:00:00Z", "2026-01-01\n"]) {
      expect(() => proratedShareCents("0", 0, "2026-01", date as string, null)).toThrow(RangeError);
      if (date !== null) {
        expect(() => proratedShareCents("0", 0, "2026-01", "2026-01-01", date as string)).toThrow(RangeError);
      }
    }
  });

  test("rejects malformed months, reversed ranges, and missing financial inputs even outside contract", () => {
    for (const month of [null, undefined, "", "2026-1", "2026-00", "2026-13", "0000-01", "2026-01-01", "2026-01\n"]) {
      expect(() => proratedShareCents("0", 0, month as string, "2026-01-01", null)).toThrow(RangeError);
    }
    expect(() => proratedShareCents("0", 0, "2026-01", "2026-03-01", "2026-02-28")).toThrow(RangeError);
    expect(() => proratedShareCents(null as unknown as string, 0, "2026-01", "2026-02-01", null)).toThrow(RangeError);
    expect(() => proratedShareCents("0", null as unknown as number, "2026-01", "2026-02-01", null)).toThrow(RangeError);
  });
});
