import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { Earning, Locker, Monthly, Profile, Share, Snapshot } from "../../lib/partner-cabinet/contract";
import type { ScenarioOptions, ScenarioResult } from "../../lib/partner-cabinet/scenarios";

type ScenarioApi = typeof import("../../lib/partner-cabinet/scenarios");
let api: ScenarioApi;
let originalFetch: typeof globalThis.fetch;
test.beforeAll(() => {
  originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Pure scenario tests forbid network access"); };
  const directory = process.env.CABINET_TEST_LIB_ROOT ?? resolve(__dirname, "../../lib/partner-cabinet");
  api = createRequire(__filename)(resolve(directory, "scenarios.ts")) as ScenarioApi;
});
test.afterAll(() => { globalThis.fetch = originalFetch; });

const options: ScenarioOptions = { mode: "current", cutoff: "2024-02-15", today: "2024-02-15" };
function profile(patch: Partial<Profile> = {}): Profile {
  return {
    id: "synthetic-alice", revision: 1, fullName: "Synthetic Alice", email: "alice@scenario.invalid",
    phone: "00000000", city: "Synthetic City", partnerType: "person", companyName: "", companyRegNo: "",
    address: "Synthetic address", vatPayer: false, vatNo: "", status: "approved", idVerified: true,
    idMethod: "Synthetic only", ndaSignedOn: "2024-01-01", iban: null, maskedIban: null, ibanRedacted: true,
    bankRevision: 0, bankVerifiedRevision: null, bankChangedAt: null, applicationId: null, applicationRevision: null,
    ...patch,
  };
}
function locker(patch: Partial<Locker> = {}): Locker {
  return {
    id: "synthetic-locker", revision: 1, name: "Synthetic Locker", city: "Synthetic City", address: "Synthetic address",
    description: "", externalId: "", status: "operating", active: true, forSale: true, openingBalanceVerified: true,
    shareTotalBps: 10000, availableBps: 0, pricePerPercentCents: "10000", minShareBps: 1,
    palletPlaces: 2, palletPriceCents: "3", compartments: 10, photoPath: null, maxMonthlyCents: "2900", ...patch,
  };
}
function share(patch: Partial<Share> = {}): Share {
  return {
    id: "synthetic-share", revision: 1, partnerId: "synthetic-alice", lockerId: "synthetic-locker",
    shareBps: 10000, investmentCents: "2000", startOn: "2024-02-01", endOn: "2024-02-29",
    contractNo: "SYNTHETIC-CONTRACT", status: "active", reservationId: null, ...patch,
  };
}
function earning(patch: Partial<Earning> = {}): Earning {
  return {
    partnerId: "synthetic-alice", lockerId: "synthetic-locker", month: "2024-02", complete: false,
    dataUntil: "2024-02-15", parcels: 15, lockerRevenueCents: "1500", partnerRevenueCents: "1500", shareBps: 10000, ...patch,
  };
}
function month(patch: Partial<Monthly> = {}): Monthly {
  return {
    id: "synthetic-month", revision: 1, lockerId: "synthetic-locker", month: "2024-02", complete: false,
    dataUntil: "2024-02-15", parcels: 15, parcelRevenueCents: "1500", palletsRented: 0, palletPriceCents: "0",
    storageRevenueCents: "0", extrasRevenueCents: "0", otherRevenueCents: "0", totalRevenueCents: "1500",
    extraRows: [], note: "SYNTHETIC-ADMIN-PRIVATE-NOTE", ...patch,
  };
}
function snapshot(patch: Partial<Snapshot> = {}): Snapshot {
  return {
    schemaVersion: "native-partner-cabinet-v1", mode: "database", scope: "partner", profile: profile(),
    permissions: { canEditProfile: true, canReserve: true, canReadFinancials: true, canAdminister: false },
    settings: { revision: 1, enabled: true, catalogEnabled: true, holdDays: 7, vatBps: 2100, requireApproval: true, pendingMaxActive: 3 },
    profiles: [], lockers: [locker()], extras: [], shares: [share()], reservations: [], payments: [],
    months: [], earnings: [earning()], payouts: [], payoutLines: [], audit: [], limits: { maxRows: 500, truncated: false }, ...patch,
  };
}
function calculate(state = snapshot(), patch: Partial<ScenarioOptions> = {}): ScenarioResult {
  return api.calculateScenario(state, { ...options, ...patch });
}
function future(patch: Partial<Snapshot> = {}): Snapshot {
  return snapshot({ shares: [share({ startOn: "2024-03-01", endOn: "2024-03-31" })], earnings: [], ...patch });
}
function expectUnavailable(result: ScenarioResult) {
  expect(result.available).toBe(false);
  expect(result.basisMissing).toBe(true);
  expect(result.totalNetCents).toBeNull();
  expect(result.paybackDate).toBeNull();
  expect(result.warnings.length).toBeGreaterThan(0);
}

test("owned authorized earnings alone provide turnover, including an unavailable admin-month collection", () => {
  const state = snapshot();
  Object.defineProperty(state, "months", { get() { throw new Error("Partner must never read private admin monthly rows"); } });
  const result = calculate(state);
  expect(result.available).toBe(true);
  expect(result.actualNetCents).toBe("1500");
  expect(result.remainingForecastCents).toBe("1400");
  expect(result.totalNetCents).toBe("2900");
  expect(result.basis[0].normalizedMonthlyCents).toBe("2900");
  expect(result.basis[0].observed[0]).toEqual({
    month: "2024-02", dataUntil: "2024-02-15", observedDays: 15, monthDays: 29, incomplete: true,
  });
});

test("foreign partner earnings/shares/maximums and admin notes never enter an owned scenario", () => {
  const state = snapshot({
    shares: [share(), share({ id: "foreign-share", partnerId: "synthetic-bob", lockerId: "foreign-locker", investmentCents: "99999999" })],
    lockers: [locker(), locker({ id: "foreign-locker", maxMonthlyCents: "99999999" })],
    earnings: [earning(), earning({ partnerId: "synthetic-bob", lockerRevenueCents: "99999999", partnerRevenueCents: "99999999" })],
    months: [month({ totalRevenueCents: "99999999" })],
  });
  const result = calculate(state);
  expect(result.totalInvestmentCents).toBe("2000");
  expect(result.actualNetCents).toBe("1500");
  expect(result.remainingForecastCents).toBe("1400");
  expect(JSON.stringify(result)).not.toContain("99999999");
  expect(JSON.stringify(result)).not.toContain("SYNTHETIC-ADMIN-PRIVATE-NOTE");
  expect(result.basis.map(row => row.lockerId)).toEqual(["synthetic-locker"]);
});

test("only the latest three cutoff-safe months are normalized; future revisions are excluded", () => {
  const rows = [
    earning({ month: "2024-02", dataUntil: "2024-02-29", complete: true, lockerRevenueCents: "100", partnerRevenueCents: "100" }),
    earning({ month: "2024-03", dataUntil: "2024-03-31", complete: true, lockerRevenueCents: "200", partnerRevenueCents: "200" }),
    earning({ month: "2024-04", dataUntil: "2024-04-30", complete: true, lockerRevenueCents: "300", partnerRevenueCents: "300" }),
    earning({ month: "2024-05", dataUntil: "2024-05-15", lockerRevenueCents: "150", partnerRevenueCents: "150" }),
    earning({ month: "2024-06", dataUntil: "2024-06-30", lockerRevenueCents: "99999999", partnerRevenueCents: "99999999" }),
  ];
  const result = calculate(snapshot({ shares: [share({ endOn: "2024-06-30" })], earnings: rows }), { cutoff: "2024-05-15", today: "2024-05-15" });
  expect(result.available).toBe(true);
  expect(result.basis[0].observed.map(row => row.month)).toEqual(["2024-05", "2024-04", "2024-03"]);
  expect(result.basis[0].normalizedMonthlyCents).toBe("270");
  expect(result.actualNetCents).toBe("750");
  expect(result.remainingForecastCents).toBe("409");
  expect(result.projections).toEqual([
    { lockerId: "synthetic-locker", month: "2024-05", amountCents: "139" },
    { lockerId: "synthetic-locker", month: "2024-06", amountCents: "270" },
  ]);
  expect(JSON.stringify(result)).not.toContain("99999999");
  expect(result.provisional).toBe(true);
});

test("partial actual accrual passes through once, while the remaining month starts strictly after cutoff", () => {
  const result = calculate(snapshot({ shares: [share({ shareBps: 5000 })], earnings: [earning({ partnerRevenueCents: "777", shareBps: 5000 })] }));
  expect(result.actualNetCents).toBe("777");
  expect(result.remainingForecastCents).toBe("700");
  expect(result.totalNetCents).toBe("1477");
  expect(result.provisional).toBe(true);
  expect(result.warnings.some(row => row.code === "partial_actual")).toBe(true);
  expect(result.warnings.some(row => row.code === "partial_basis")).toBe(true);
  expect(result.projections).toHaveLength(1);
});

test("an observed row newer than the cutoff is not usable for actuals or turnover", () => {
  const result = calculate(snapshot({ earnings: [earning({ dataUntil: "2024-02-16" })] }));
  expectUnavailable(result);
  expect(result.actualNetCents).toBeNull();
  expect(result.knownActualNetCents).toBeNull();
  expect(result.remainingForecastCents).toBeNull();
});

test("identical locker/month rows are deduplicated for both actuals and normalization", () => {
  const result = calculate(snapshot({ earnings: [earning(), earning()] }));
  expect(result.available).toBe(true);
  expect(result.actualNetCents).toBe("1500");
  expect(result.remainingForecastCents).toBe("1400");
  expect(result.basis[0].observed).toHaveLength(1);
});

test("conflicting locker/month versions are unavailable rather than double-counted or silently selected", () => {
  expectUnavailable(calculate(snapshot({ earnings: [earning(), earning({ lockerRevenueCents: "1501" })] })));
  expectUnavailable(calculate(snapshot({ earnings: [earning(), earning({ partnerRevenueCents: "1501" })] })));
});

test("source month normalization is rational until the final partner/locker/month rounding", () => {
  const result = calculate(snapshot({
    shares: [share({ shareBps: 3333, endOn: "2024-03-31" })],
    earnings: [earning({ dataUntil: "2024-02-15", lockerRevenueCents: "1", partnerRevenueCents: "0" })],
  }));
  const numerator = BigInt(29) * BigInt(3333);
  const denominator = BigInt(15) * BigInt(10000);
  const roundedMarch = (numerator * BigInt(2) + denominator) / (denominator * BigInt(2));
  expect(result.projections.find(row => row.month === "2024-03")?.amountCents).toBe(roundedMarch.toString());
  expect(result.basis[0].normalizedMonthlyCents).toBe("2");
  expect(result.provisional).toBe(true);
});

test("explicit observed zero remains zero, not missing data", () => {
  const result = calculate(snapshot({ earnings: [earning({ lockerRevenueCents: "0", partnerRevenueCents: "0" })] }));
  expect(result.available).toBe(true);
  expect(result.actualNetCents).toBe("0");
  expect(result.remainingForecastCents).toBe("0");
  expect(result.totalNetCents).toBe("0");
  expect(result.paybackDate).toBeNull();
});

test("missing actual coverage stays null even when a maximum forecast is available", () => {
  const result = calculate(snapshot({ earnings: [] }), { mode: "maximum" });
  expectUnavailable(result);
  expect(result.actualNetCents).toBeNull();
  expect(result.knownActualNetCents).toBeNull();
  expect(result.remainingForecastCents).toBe("1400");
  expect(result.warnings.some(row => row.code === "actual_missing")).toBe(true);
});

test("incomplete historical coverage does not fill the gap with forecast or accounting zero", () => {
  const result = calculate(snapshot({ earnings: [earning({ dataUntil: "2024-02-10", lockerRevenueCents: "1000", partnerRevenueCents: "1000" })] }));
  expectUnavailable(result);
  expect(result.actualNetCents).toBeNull();
  expect(result.knownActualNetCents).toBe("1000");
  expect(result.remainingForecastCents).toBe("1400");
});

test("missing turnover cannot fall back to private admin months or arbitrary plan fields", () => {
  const state = snapshot({
    earnings: [],
    months: [month()],
    lockers: [locker({ planDailyParcels: 100000, averageParcelCents: "999999", planOtherCents: "999999" })],
  });
  const result = calculate(state);
  expectUnavailable(result);
  expect(result.remainingForecastCents).toBeNull();
  expect(result.basis[0].available).toBe(false);
  expect(result.warnings.some(row => row.code === "turnover_missing")).toBe(true);
});

test("maximum uses only the authorized owned locker amount, never foreign or raw capacity parameters", () => {
  const state = future({
    lockers: [
      locker({ maxMonthlyCents: null, maxDailyParcels: 100000, averageParcelCents: "999999" }),
      locker({ id: "foreign-locker", maxMonthlyCents: "999999" }),
    ],
  });
  const unavailable = calculate(state, { mode: "maximum" });
  expectUnavailable(unavailable);
  expect(unavailable.remainingForecastCents).toBeNull();
  expect(JSON.stringify(unavailable)).not.toContain("999999");
  state.lockers[0].maxMonthlyCents = "3100";
  const available = calculate(state, { mode: "maximum" });
  expect(available.available).toBe(true);
  expect(available.actualNetCents).toBe("0");
  expect(available.remainingForecastCents).toBe("3100");
});

test("maximum remains unavailable without an owned share or when financial permission is absent", () => {
  expectUnavailable(calculate(snapshot({ shares: [] }), { mode: "maximum" }));
  const state = snapshot();
  state.permissions.canReadFinancials = false;
  const result = calculate(state, { mode: "maximum" });
  expectUnavailable(result);
  expect(result.totalInvestmentCents).toBeNull();
  expect(result.actualNetCents).toBeNull();
  expect(result.basis).toEqual([]);
});

test("partner never receives a plan mode or another partner's selected scenario", () => {
  const state = snapshot();
  expect(api.calculateScenarios(state, options.cutoff, { today: options.today }).map(row => row.mode)).toEqual(["current", "maximum"]);
  const plan = calculate(state, { mode: "plan" });
  expectUnavailable(plan);
  expect(plan.totalInvestmentCents).toBeNull();
  expect(plan.basis).toEqual([]);
  const foreign = calculate(state, { partnerId: "synthetic-bob" });
  expectUnavailable(foreign);
  expect(foreign.totalInvestmentCents).toBeNull();
});

test("admin selected-partner plan uses exact 30.4 and only active configured extras", () => {
  const state = future({
    scope: "admin", profile: null, profiles: [profile(), profile({ id: "synthetic-bob" })],
    permissions: { canEditProfile: false, canReserve: false, canReadFinancials: true, canAdminister: true },
    lockers: [locker({ planDailyParcels: 1, averageParcelCents: "1", planPallets: 2, palletPriceCents: "3", planOtherCents: "4" })],
    shares: [
      share({ startOn: "2024-03-01", endOn: "2024-03-31" }),
      share({ id: "foreign-share", partnerId: "synthetic-bob", startOn: "2024-03-01", endOn: "2024-03-31", investmentCents: "999999" }),
    ],
    extras: [
      { id: "active-extra", lockerId: "synthetic-locker", kind: "Synthetic", places: 2, priceCents: "5", active: true },
      { id: "inactive-extra", lockerId: "synthetic-locker", kind: "Synthetic", places: 999, priceCents: "99", active: false },
    ],
  });
  expectUnavailable(calculate(state, { mode: "plan" }));
  const result = calculate(state, { mode: "plan", partnerId: "synthetic-alice" });
  expect(result.available).toBe(true);
  expect(result.totalInvestmentCents).toBe("2000");
  expect(result.actualNetCents).toBe("0");
  expect(result.remainingForecastCents).toBe("50");
  expect(result.basis[0].normalizedMonthlyCents).toBe("50");
  expect(JSON.stringify(result)).not.toContain("999999");
  expect(api.calculateScenarios(state, options.cutoff, { today: options.today, partnerId: "synthetic-alice" }).map(row => row.mode)).toEqual(["current", "maximum", "plan"]);
  state.lockers[0].planDailyParcels = null;
  expectUnavailable(calculate(state, { mode: "plan", partnerId: "synthetic-alice" }));
});

test("admin current scenario uses monthly turnover while actuals remain selected-partner earnings", () => {
  const state = snapshot({
    scope: "admin", permissions: { canEditProfile: false, canReserve: false, canReadFinancials: true, canAdminister: true },
    months: [month({ totalRevenueCents: "4500" })],
  });
  const result = calculate(state, { partnerId: "synthetic-alice" });
  expect(result.actualNetCents).toBe("1500");
  expect(result.basis[0].normalizedMonthlyCents).toBe("8700");
  expect(result.remainingForecastCents).toBe("4200");
  state.permissions.canAdminister = false;
  expectUnavailable(calculate(state, { mode: "plan", partnerId: "synthetic-alice" }));
});

test("future tranche in the cutoff month requires no pre-start actuals and begins inclusively", () => {
  const result = calculate(snapshot({ shares: [share({ startOn: "2024-02-20", endOn: "2024-02-22" })], earnings: [] }), { mode: "maximum" });
  expect(result.available).toBe(true);
  expect(result.actualNetCents).toBe("0");
  expect(result.remainingForecastCents).toBe("300");
  expect(result.projections).toEqual([{ lockerId: "synthetic-locker", month: "2024-02", amountCents: "300" }]);
  expect(result.paybackDate).toBeNull();
});

for (const [year, end, maximum, expected] of [
  ["2024", "29", "2900", "100"],
  ["2023", "28", "2800", "100"],
] as const) {
  test(`calendar denominator and inclusive final day are correct in February ${year}`, () => {
    const cutoff = `${year}-02-${String(Number(end) - 1).padStart(2, "0")}`;
    const result = calculate(snapshot({
      shares: [share({ startOn: `${year}-02-${end}`, endOn: `${year}-02-${end}`, investmentCents: "100" })],
      lockers: [locker({ maxMonthlyCents: maximum })], earnings: [],
    }), { mode: "maximum", cutoff, today: cutoff });
    expect(result.available).toBe(true);
    expect(result.remainingForecastCents).toBe(expected);
    expect(result.paybackDate).toBe(`${year}-02-${end}`);
    expect(result.paybackIsForecast).toBe(true);
  });
}

test("multi-tranche fractions round once per partner/locker/month, not once per tranche", () => {
  const state = future({
    lockers: [locker({ maxMonthlyCents: "100" })],
    shares: [
      share({ id: "half-one", startOn: "2024-03-01", endOn: "2024-03-31", shareBps: 50 }),
      share({ id: "half-two", startOn: "2024-03-01", endOn: "2024-03-31", shareBps: 50 }),
    ],
  });
  const result = calculate(state, { mode: "maximum" });
  expect(result.available).toBe(true);
  expect(result.projections).toHaveLength(1);
  expect(result.remainingForecastCents).toBe("1");
  expect(result.projections[0].amountCents).toBe("1");
});

test("different lockers round separately and staggered tranche dates retain calendar denominators", () => {
  const result = calculate(future({
    lockers: [locker({ maxMonthlyCents: "1" }), locker({ id: "second-locker", maxMonthlyCents: "1" })],
    shares: [
      share({ startOn: "2024-03-01", endOn: "2024-03-31", shareBps: 5000 }),
      share({ id: "second-share", lockerId: "second-locker", startOn: "2024-03-01", endOn: "2024-03-31", shareBps: 5000 }),
    ],
  }), { mode: "maximum" });
  expect(result.remainingForecastCents).toBe("2");
  expect(result.projections.map(row => row.amountCents)).toEqual(["1", "1"]);
  const staggered = calculate(future({
    lockers: [locker({ maxMonthlyCents: "3100" })],
    shares: [
      share({ startOn: "2024-03-01", endOn: "2024-03-10", shareBps: 5000 }),
      share({ id: "later-share", startOn: "2024-03-20", endOn: "2024-03-31", shareBps: 5000 }),
    ],
  }), { mode: "maximum" });
  expect(staggered.remainingForecastCents).toBe("1100");
  expect(staggered.projections).toHaveLength(1);
});

test("aggregate investment and forecast retain odd integer cents beyond 2^53 without oversized input rows", () => {
  const amount = "8999999999999";
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    locker: locker({ id: `locker-${index}`, maxMonthlyCents: amount }),
    share: share({ id: `share-${index}`, lockerId: `locker-${index}`, startOn: "2024-03-01", endOn: "2024-03-31", investmentCents: amount }),
  }));
  const expected = (BigInt(amount) * BigInt(rows.length)).toString();
  const result = calculate(future({
    lockers: rows.map(row => row.locker), shares: rows.map(row => row.share),
    limits: { maxRows: 2000, truncated: false },
  }), { mode: "maximum" });
  expect(BigInt(expected) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
  expect(BigInt(expected) % BigInt(2)).toBe(BigInt(1));
  expect(result.available).toBe(true);
  expect(result.totalInvestmentCents).toBe(expected);
  expect(result.remainingForecastCents).toBe(expected);
  expect(result.totalNetCents).toBe(expected);
  expect(result.projections).toHaveLength(1001);
  expect(result.paybackDate).toBe("2024-03-31");
});

test("historical payback is explicitly an upper bound; expired contracts receive no future projection", () => {
  const result = calculate(snapshot({
    shares: [share({ startOn: "2024-01-01", endOn: "2024-01-31", status: "ended", investmentCents: "500" })],
    earnings: [earning({ month: "2024-01", dataUntil: "2024-01-31", complete: true, partnerRevenueCents: "1000" })],
    lockers: [locker({ maxMonthlyCents: null })],
  }), { mode: "maximum" });
  expect(result.available).toBe(true);
  expect(result.actualNetCents).toBe("1000");
  expect(result.remainingForecastCents).toBe("0");
  expect(result.totalNetCents).toBe("1000");
  expect(result.paybackDate).toBe("2024-01-31");
  expect(result.paybackDateIsUpperBound).toBe(true);
  expect(result.paybackIsForecast).toBe(false);
  expect(result.projections).toEqual([]);
});

test("payback is never invented after the final contract date", () => {
  const result = calculate(future({ shares: [share({ startOn: "2024-03-31", endOn: "2024-03-31", investmentCents: "101" })], lockers: [locker({ maxMonthlyCents: "3100" })] }), { mode: "maximum" });
  expect(result.remainingForecastCents).toBe("100");
  expect(result.paybackDate).toBeNull();
  expect(result.paybackIsForecast).toBe(false);
  expect(result.warnings.some(row => row.code === "payback_unavailable")).toBe(true);
});

test("the complete supported 1900–2100 date range stays bounded and precise", () => {
  const result = calculate(future({
    shares: [share({ startOn: "1900-01-02", endOn: "2100-12-31", investmentCents: "9000000000000" })],
    lockers: [locker({ maxMonthlyCents: "100" })],
  }), { mode: "maximum", cutoff: "1900-01-01", today: "2100-12-31" });
  expect(result.available).toBe(true);
  expect(result.projections).toHaveLength(2412);
  expect(result.remainingForecastCents).toBe("241197");
  expect(result.paybackDate).toBeNull();
  expect(result.projections.at(-1)?.month).toBe("2100-12");
});

test("truncation makes aggregate totals and payback unavailable without discarding known actual evidence", () => {
  const result = calculate(snapshot({ limits: { maxRows: 1, truncated: true } }));
  expectUnavailable(result);
  expect(result.actualNetCents).toBeNull();
  expect(result.knownActualNetCents).toBe("1500");
  expect(result.remainingForecastCents).toBeNull();
  expect(result.warnings.some(row => row.code === "truncated")).toBe(true);
});

for (const cutoff of ["1899-12-31", "2101-01-01", "2023-02-29", "2024-13-01", "2024-02-30", "2024-2-15", "2024-02-16"]) {
  test(`invalid or future selected cutoff ${cutoff} is unavailable`, () => {
    const result = calculate(snapshot(), { cutoff });
    expectUnavailable(result);
    expect(result.totalInvestmentCents).toBeNull();
    expect(result.basis).toEqual([]);
  });
}

for (const investmentCents of ["NaN", "1.2", "9000000000001", "-1", "1e3"]) {
  test(`invalid investment cents ${investmentCents} never enter scenario totals`, () => {
    const result = calculate(snapshot({ shares: [share({ investmentCents })] }));
    expectUnavailable(result);
    expect(result.totalInvestmentCents).toBeNull();
  });
}

for (const shareBps of [0, 10001, 1.5, Number.NaN]) {
  test(`invalid share bps ${String(shareBps)} is rejected`, () => {
    expectUnavailable(calculate(snapshot({ shares: [share({ shareBps })] })));
  });
}

test("duplicate IDs, reversed dates, and overlapping shares exceeding 100% are rejected", () => {
  expectUnavailable(calculate(snapshot({ shares: [share(), share()] })));
  expectUnavailable(calculate(snapshot({ shares: [share({ startOn: "2024-03-01", endOn: "2024-02-29" })] })));
  expectUnavailable(calculate(snapshot({ shares: [share(), share({ id: "second-overlap" })] })));
});

test("calculator does not mutate an authorized snapshot", () => {
  const state = snapshot();
  const before = JSON.stringify(state);
  calculate(state);
  expect(JSON.stringify(state)).toBe(before);
  expect(() => JSON.stringify(calculate(state))).not.toThrow();
});
