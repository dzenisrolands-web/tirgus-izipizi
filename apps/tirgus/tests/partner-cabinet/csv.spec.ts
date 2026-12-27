import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import type { Scope } from "../../lib/partner-cabinet/contract";

type CsvApi = {
  csvCell(value: string | null, trustedNumeric?: boolean): string;
  euroDecimal(cents: string): string;
  cabinetCsv(value: unknown, name: string, scope: Scope): string;
};
let csv: CsvApi;
test.beforeAll(async () => {
  const directory = process.env.CABINET_TEST_LIB_ROOT ?? resolve(__dirname, "../../lib/partner-cabinet");
  csv = createRequire(__filename)(resolve(directory, "csv.ts")) as CsvApi;
});
const registry = () => ["synthetic-id", "synthetic-owner", "Synthetic Locker", "333", "9007199254740993", "2024-01-01", "2024-12-31", "SYNTHETIC", "active"];
const payout = () => ["synthetic-id", "synthetic-owner", "2024-01-01", "2024-06-30", "regular", "approved", "100", "21", "121", "2100", "Synthetic", "", null, null, "", "", "daily-net-v1"];

test("CSV text is quoted and spreadsheet formula prefixes are neutralized including whitespace/BOM", () => {
  for (const value of ["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", " \t=1", "\uFEFF=1", "\ttext", "\rtext", "\ntext"]) {
    expect(csv.csvCell(value)).toBe(`"'${value}"`);
  }
  expect(csv.csvCell('Synthetic; "quoted"\r\nnext')).toBe('"Synthetic; ""quoted""\r\nnext"');
  expect(csv.csvCell(null)).toBe('""');
});

test("CSV cents format with BigInt exactly, retain negative values, and reject unavailable or decimal cents", () => {
  expect(csv.euroDecimal("9007199254740993")).toBe("90071992547409,93");
  expect(csv.euroDecimal("-1")).toBe("-0,01");
  expect(csv.euroDecimal("0")).toBe("0,00");
  for (const value of ["", "1.5", "NaN", "1e6", "undefined", "null", " 100", "1".repeat(103)]) {
    expect(() => csv.euroDecimal(value)).toThrow();
  }
});

test("CSV includes UTF-8 BOM and CRLF with canonical columns and trusted validated numeric output", () => {
  const row = registry();
  row[2] = '=HYPERLINK("https://synthetic.invalid")';
  row[4] = "-9007199254740993";
  const result = csv.cabinetCsv({ report: "registry", rows: [row] }, "registry", "partner");
  expect(result.startsWith("\uFEFF")).toBe(true);
  expect(result.endsWith("\r\n")).toBe(true);
  expect(result).toContain('"-90071992547409,93"');
  expect(result).not.toContain("\"'-90071992547409,93\"");
  expect(result).toContain("\"'=HYPERLINK(\"\"https://synthetic.invalid\"\")\"");
});

test("CSV refuses malformed projections, unexpected numeric types and excess rows instead of exporting silently", () => {
  for (const value of [
    null, {}, { report: "payouts", rows: [] },
    { report: "registry", rows: [[...registry(), "extra"]] },
    { report: "registry", rows: [[...registry().slice(0, 3), 333, ...registry().slice(4)]] },
    { report: "registry", rows: [[...registry().slice(0, 3), "1e3", ...registry().slice(4)]] },
    { report: "registry", rows: [[...registry().slice(0, 4), "1.5", ...registry().slice(5)]] },
    { report: "registry", rows: [["x".repeat(4097), ...registry().slice(1)]] },
    { report: "registry", rows: Array.from({ length: 10001 }, registry) },
  ]) expect(() => csv.cabinetCsv(value, "registry", "admin")).toThrow();
  expect(() => csv.cabinetCsv({ report: "unknown", rows: [] }, "unknown", "admin")).toThrow();
});

test("CSV rejects partner-wide contacts and unexpected full payout IBAN, preserving null as blank", () => {
  expect(() => csv.cabinetCsv({ report: "partners", rows: [] }, "partners", "partner")).toThrow();
  const row = payout();
  const result = csv.cabinetCsv({ report: "payouts", rows: [row] }, "payouts", "partner");
  expect(result).toContain('"Synthetic";"";"";"";"";"";"daily-net-v1"');
  row[12] = "LV00SYNTHETICONLY";
  expect(() => csv.cabinetCsv({ report: "payouts", rows: [row] }, "payouts", "partner")).toThrow("bank disclosure");
});

test("partner monthly CSV uses own seven-column report rather than admin breakdown", () => {
  const rows = [["Synthetic Locker", "2024-02", "true", "2024-02-29", "10", "100000", "1000"]];
  const result = csv.cabinetCsv({ report: "monthly", rows }, "monthly", "partner");
  expect(result).toContain('"1000,00";"10,00"');
  expect(() => csv.cabinetCsv({ report: "monthly", rows }, "monthly", "admin")).toThrow("row");
});
