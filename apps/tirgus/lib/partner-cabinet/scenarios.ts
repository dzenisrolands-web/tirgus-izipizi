import type { Earning, Locker, Share, Snapshot } from "./contract";

export type ScenarioMode = "current" | "maximum" | "plan";
export type ScenarioWarning = { code: string; message: string; lockerId?: string; month?: string };
export type ScenarioBasis = {
  lockerId: string; mode: ScenarioMode; available: boolean;
  normalizedMonthlyCents: string | null;
  observed: { month: string; dataUntil: string; observedDays: number; monthDays: number; incomplete: boolean }[];
};
export type ScenarioProjection = { lockerId: string; month: string; amountCents: string };
export type ScenarioResult = {
  mode: ScenarioMode; cutoff: string; available: boolean; basisMissing: boolean; provisional: boolean;
  totalInvestmentCents: string | null; actualNetCents: string | null; knownActualNetCents: string | null;
  remainingForecastCents: string | null; totalNetCents: string | null;
  paybackDate: string | null; paybackIsForecast: boolean; paybackDateIsUpperBound: boolean;
  basis: ScenarioBasis[]; projections: ScenarioProjection[]; warnings: ScenarioWarning[];
};
export type ScenarioOptions = { mode: ScenarioMode; cutoff: string; today?: string; partnerId?: string };

type Rational = { n: bigint; d: bigint };
type DatedShare = { row: Share; start: number; end: number };
type BasisValue = { value: Rational | null; source: ScenarioBasis; coverage: number };
type ProjectionGroup = { lockerId: string; month: string; start: number; end: number; shares: DatedShare[]; basis: BasisValue };
const ZERO = BigInt(0);
const ONE = BigInt(1);
const MAX = BigInt("9000000000000");
const DAY = 86400000;

function rational(n: bigint, d = ONE): Rational {
  if (d <= ZERO) throw new Error("Nederīgs aprēķina dalītājs.");
  let a = n < ZERO ? -n : n, b = d;
  while (b !== ZERO) { const rest = a % b; a = b; b = rest; }
  return { n: n / a, d: d / a };
}
function add(a: Rational, b: Rational): Rational { return rational(a.n * b.d + b.n * a.d, a.d * b.d); }
function multiply(a: Rational, n: bigint, d = ONE): Rational { return rational(a.n * n, a.d * d); }
function round(value: Rational): bigint {
  const absolute = value.n < ZERO ? -value.n : value.n;
  const result = (absolute * BigInt(2) + value.d) / (value.d * BigInt(2));
  return value.n < ZERO ? -result : result;
}
function cents(value: unknown, signed = false): bigint {
  if (typeof value !== "string" || !(signed ? /^-?\d+$/ : /^\d+$/).test(value)) throw new Error("Trūkst precīzas centu summas vai tās formāts nav derīgs.");
  const result = BigInt(value);
  if (result > MAX || result < -MAX) throw new Error("Centu summa pārsniedz atļauto robežu.");
  return result;
}
function integer(value: unknown, maximum: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > maximum) throw new Error("Trūkst derīga vesela parametra.");
  return value;
}
function day(value: string): number {
  if (!/^(19|20)\d{2}-\d{2}-\d{2}$|^2100-\d{2}-\d{2}$/.test(value)) throw new Error("Datumam jābūt YYYY-MM-DD diapazonā 1900–2100.");
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error("Datums nav derīgs.");
  return time / DAY;
}
function iso(value: number): string { return new Date(value * DAY).toISOString().slice(0, 10); }
function monthStart(value: number): number { const d = new Date(value * DAY); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / DAY; }
function nextMonth(value: number): number { const d = new Date(value * DAY); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY; }
function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Mēnesim jābūt YYYY-MM.");
  const start = day(`${month}-01`);
  const next = nextMonth(start);
  return { start, end: next - 1, days: next - start };
}
function resultBase(mode: ScenarioMode, cutoff: string): ScenarioResult {
  return {
    mode, cutoff, available: false, basisMissing: true, provisional: false,
    totalInvestmentCents: null, actualNetCents: null, knownActualNetCents: null, remainingForecastCents: null, totalNetCents: null,
    paybackDate: null, paybackIsForecast: false, paybackDateIsUpperBound: false, basis: [], projections: [], warnings: [],
  };
}
function warning(result: ScenarioResult, code: string, message: string, lockerId?: string, month?: string) {
  result.warnings.push({ code, message, ...(lockerId ? { lockerId } : {}), ...(month ? { month } : {}) });
}

function basisFor(snapshot: Snapshot, locker: Locker | undefined, lockerId: string, partnerId: string, mode: ScenarioMode, cutoff: number, result: ScenarioResult): BasisValue {
  const source: ScenarioBasis = { lockerId, mode, available: false, normalizedMonthlyCents: null, observed: [] };
  let coverage = cutoff;
  let value: Rational | null = null;
  if (!locker) {
    warning(result, "locker_missing", "Pakomāta apstiprinātie parametri nav pieejami.", lockerId);
    return { value, source, coverage };
  }
  if (mode === "current") {
    const turnover = snapshot.scope === "partner"
      ? snapshot.earnings.filter((row) => row.partnerId === partnerId).map((row) => ({
        lockerId: row.lockerId, month: row.month, dataUntil: row.dataUntil, complete: row.complete, totalRevenueCents: row.lockerRevenueCents,
      }))
      : snapshot.months;
    const candidates = turnover.filter((row) => row.lockerId === lockerId && day(row.dataUntil) <= cutoff && monthBounds(row.month).start <= cutoff)
      .slice().sort((a, b) => b.month.localeCompare(a.month));
    const unique = new Map<string, (typeof candidates)[number]>();
    for (const row of candidates) {
      const previous = unique.get(row.month);
      if (previous && (previous.totalRevenueCents !== row.totalRevenueCents || previous.dataUntil !== row.dataUntil || previous.complete !== row.complete)) {
        throw new Error("Vienam pakomātam atgrieztas konfliktējošas viena mēneša datu versijas.");
      }
      unique.set(row.month, row);
    }
    const rows = Array.from(unique.values()).slice(0, 3);
    let normalized = rational(ZERO);
    for (const row of rows) {
      const bounds = monthBounds(row.month);
      const until = Math.min(day(row.dataUntil), bounds.end);
      if (until < bounds.start) throw new Error("Mēneša datu aktualitāte ir pirms mēneša sākuma.");
      const observedDays = until - bounds.start + 1;
      normalized = add(normalized, rational(cents(row.totalRevenueCents, true) * BigInt(bounds.days), BigInt(observedDays)));
      const incomplete = !row.complete || observedDays !== bounds.days;
      source.observed.push({ month: row.month, dataUntil: row.dataUntil, observedDays, monthDays: bounds.days, incomplete });
      coverage = Math.max(coverage, until);
      if (incomplete) {
        result.provisional = true;
        warning(result, "partial_basis", "Nepilna mēneša ieņēmumi normalizēti pēc novēroto kalendāra dienu skaita; scenārijs ir provizorisks.", lockerId, row.month);
      }
    }
    if (rows.length) value = multiply(normalized, ONE, BigInt(rows.length));
    else warning(result, "turnover_missing", "Līdz izvēlētajam datumam nav pieejamu mēneša ieņēmumu datu scenārija pamatam.", lockerId);
    if (rows.length > 0 && rows.length < 3) {
      result.provisional = true;
      warning(result, "short_basis", `Scenārija pamatā ir tikai ${rows.length} pieejami mēneši, nevis trīs.`, lockerId);
    }
  } else if (mode === "maximum") {
    if (locker.maxMonthlyCents == null) warning(result, "maximum_missing", "Apstiprinātais maksimālais mēneša ieņēmumu apjoms nav pieejams.", lockerId);
    else value = rational(cents(locker.maxMonthlyCents));
  } else {
    const parcels = integer(locker.planDailyParcels, 100000);
    const pallets = integer(locker.planPallets, 10000);
    const average = cents(locker.averageParcelCents);
    const palletPrice = cents(locker.palletPriceCents);
    const other = cents(locker.planOtherCents);
    const extras = snapshot.extras.filter((extra) => extra.lockerId === lockerId && extra.active)
      .reduce((total, extra) => total + BigInt(integer(extra.places, 10000)) * cents(extra.priceCents), ZERO);
    value = add(rational(BigInt(parcels) * BigInt(304) * average, BigInt(10)), rational(BigInt(pallets) * palletPrice + other + extras));
  }
  source.available = value !== null;
  source.normalizedMonthlyCents = value == null ? null : round(value).toString();
  return { value, source, coverage };
}

/** Exact rational projections; authorization and safe DTO filtering remain mandatory at the API boundary. */
export function calculateScenario(snapshot: Snapshot, options: ScenarioOptions): ScenarioResult {
  const result = resultBase(options.mode, options.cutoff);
  try {
    if (snapshot.mode !== "database") throw new Error("Scenārijam nepieciešama īstā kabineta datu atbilde.");
    if (!snapshot.permissions.canReadFinancials) throw new Error("Finanšu scenārijiem nav piekļuves.");
    const admin = snapshot.scope === "admin" && snapshot.permissions.canAdminister;
    if (snapshot.scope !== "partner" && !admin) throw new Error("Scenārijam nav atļauta konteksta.");
    if (options.mode !== "current" && options.mode !== "maximum" && options.mode !== "plan") throw new Error("Neatbalstīts scenārijs.");
    if (options.mode === "plan" && !admin) throw new Error("Plāna scenārijs ir pieejams tikai administratoram.");
    if (!admin && options.partnerId && options.partnerId !== snapshot.profile?.id) throw new Error("Cita partnera scenārijs nav pieejams.");
    const partnerId = admin ? options.partnerId ?? snapshot.profile?.id : snapshot.profile?.id;
    if (!partnerId) throw new Error("Izvēlieties partneri scenārija aprēķinam.");
    const cutoff = day(options.cutoff);
    const today = day(options.today ?? new Date().toISOString().slice(0, 10));
    if (cutoff > today) throw new Error("Aprēķina datums nedrīkst būt nākotnē.");
    const shares: DatedShare[] = snapshot.shares.filter((row) => row.partnerId === partnerId).map((row) => {
      const start = day(row.startOn), end = day(row.endOn);
      if (end < start || integer(row.shareBps, 10000) < 1 || !["active", "ended"].includes(row.status)) throw new Error("Daļas termiņš, statuss vai procentu apjoms nav derīgs.");
      cents(row.investmentCents);
      return { row, start, end };
    });
    if (!shares.length) throw new Error("Nav atgrieztu šī partnera līgumu daļu.");
    if (new Set(shares.map((share) => share.row.id)).size !== shares.length) throw new Error("Daļu ieraksti atkārtojas.");
    const ids = new Set(shares.map((share) => share.row.lockerId));
    for (const lockerId of ids) {
      const events = new Map<number, number>();
      for (const share of shares.filter((entry) => entry.row.lockerId === lockerId)) {
        events.set(share.start, (events.get(share.start) ?? 0) + share.row.shareBps);
        events.set(share.end + 1, (events.get(share.end + 1) ?? 0) - share.row.shareBps);
      }
      let activeBps = 0;
      for (const [, change] of Array.from(events).sort((a, b) => a[0] - b[0])) {
        activeBps += change;
        if (activeBps > 10000) throw new Error("Pārklājošās partnera daļas pārsniedz 100 %.");
      }
    }
    const investment = shares.reduce((total, share) => total + cents(share.row.investmentCents), ZERO);
    result.totalInvestmentCents = investment.toString();
    let missing = snapshot.limits.truncated;
    if (missing) warning(result, "truncated", "Datu atlase ir nepilnīga; kopējo rezultātu un atpelnīšanos nevar droši aprēķināt.");
    const actualRows: { row: Earning; until: number; amount: bigint }[] = [];
    const actualByMonth = new Map<string, Earning>();
    for (const row of snapshot.earnings.filter((entry) => entry.partnerId === partnerId && ids.has(entry.lockerId))) {
      const bounds = monthBounds(row.month), until = day(row.dataUntil);
      if (bounds.start > cutoff || until > cutoff) continue;
      if (until < bounds.start) throw new Error("Ieņēmumu aktualitāte ir pirms attiecīgā mēneša.");
      const key = `${row.lockerId}|${row.month}`;
      const previous = actualByMonth.get(key);
      if (previous) {
        if (previous.partnerRevenueCents !== row.partnerRevenueCents || previous.lockerRevenueCents !== row.lockerRevenueCents
          || previous.dataUntil !== row.dataUntil || previous.complete !== row.complete) throw new Error("Partnera mēneša ieņēmumu ieraksti konfliktē.");
        continue;
      }
      actualByMonth.set(key, row);
      const matching = shares.filter((share) => share.row.lockerId === row.lockerId && share.start <= Math.min(bounds.end, cutoff) && share.end >= bounds.start);
      if (!matching.length) throw new Error("Mēneša ieņēmumiem nav atbilstošas partnera līguma daļas.");
      const effectiveUntil = Math.min(until, bounds.end, Math.max(...matching.map((share) => share.end)));
      actualRows.push({ row, until: effectiveUntil, amount: cents(row.partnerRevenueCents, true) });
      if (!row.complete || until < bounds.end) {
        result.provisional = true;
        warning(result, "partial_actual", "Faktiskie partnera mēneša ieņēmumi ir provizoriski vai nepilni.", row.lockerId, row.month);
      }
    }
    const expected = new Map<string, number>();
    for (const share of shares) {
      if (share.start > cutoff) continue;
      for (let start = monthStart(share.start), count = 0; start <= Math.min(share.end, cutoff); start = nextMonth(start), count += 1) {
        if (count > 2412) throw new Error("Pārsniegta atļautā mēnešu robeža.");
        const key = `${share.row.lockerId}|${iso(start).slice(0, 7)}`;
        expected.set(key, Math.max(expected.get(key) ?? start, Math.min(nextMonth(start) - 1, share.end, cutoff)));
      }
    }
    for (const [key, requiredUntil] of expected) {
      const row = actualByMonth.get(key);
      if (!row || day(row.dataUntil) < requiredUntil) {
        missing = true;
        const [lockerId, month] = key.split("|");
        warning(result, "actual_missing", "Līguma darbības periodā līdz aprēķina datumam trūkst pilna faktiskā seguma. Trūkstošais nav 0 €.", lockerId, month);
      }
    }
    const knownActual = actualRows.reduce((total, row) => total + row.amount, ZERO);
    result.knownActualNetCents = actualRows.length || expected.size === 0 ? knownActual.toString() : null;
    result.actualNetCents = missing ? null : knownActual.toString();

    const bases = new Map<string, BasisValue>();
    const futureIds = new Set(shares.filter((share) => share.end > cutoff).map((share) => share.row.lockerId));
    let forecastMissing = snapshot.limits.truncated;
    for (const lockerId of futureIds) {
      let basis: BasisValue;
      try {
        basis = basisFor(snapshot, snapshot.lockers.find((locker) => locker.id === lockerId), lockerId, partnerId, options.mode, cutoff, result);
      } catch (cause) {
        warning(result, "basis_invalid", cause instanceof Error ? cause.message : "Nederīgs scenārija pamats.", lockerId);
        basis = { value: null, source: { lockerId, mode: options.mode, available: false, normalizedMonthlyCents: null, observed: [] }, coverage: cutoff };
      }
      bases.set(lockerId, basis);
      result.basis.push(basis.source);
      if (!basis.value) forecastMissing = true;
    }
    const groups = new Map<string, ProjectionGroup>();
    for (const share of shares) {
      if (share.end <= cutoff) continue;
      const basis = bases.get(share.row.lockerId)!;
      if (!basis.value) continue;
      const first = Math.max(share.start, Math.max(cutoff, basis.coverage) + 1);
      for (let start = monthStart(first), count = 0; start <= share.end; start = nextMonth(start), count += 1) {
        if (count > 2412) throw new Error("Pārsniegta atļautā mēnešu robeža.");
        const month = iso(start).slice(0, 7), key = `${share.row.lockerId}|${month}`;
        const group = groups.get(key) ?? { lockerId: share.row.lockerId, month, start, end: nextMonth(start) - 1, shares: [], basis };
        group.shares.push(share);
        groups.set(key, group);
      }
    }
    function contribution(group: ProjectionGroup, through: number): bigint {
      let total = rational(ZERO);
      for (const share of group.shares) {
        const first = Math.max(share.start, group.start, cutoff + 1, group.basis.coverage + 1);
        const last = Math.min(share.end, group.end, through);
        if (last >= first) total = add(total, multiply(group.basis.value!, BigInt(share.row.shareBps) * BigInt(last - first + 1), BigInt(10000) * BigInt(group.end - group.start + 1)));
      }
      return round(total);
    }
    let forecast = ZERO;
    const byMonth = new Map<string, ProjectionGroup[]>();
    for (const group of Array.from(groups.values()).sort((a, b) => a.month.localeCompare(b.month) || a.lockerId.localeCompare(b.lockerId))) {
      const amount = contribution(group, group.end);
      forecast += amount;
      result.projections.push({ lockerId: group.lockerId, month: group.month, amountCents: amount.toString() });
      byMonth.set(group.month, [...(byMonth.get(group.month) ?? []), group]);
    }
    result.remainingForecastCents = forecastMissing ? null : forecast.toString();
    result.basisMissing = missing || forecastMissing;
    result.available = !result.basisMissing;
    result.totalNetCents = result.available ? (knownActual + forecast).toString() : null;
    if (result.available && investment > ZERO) {
      let running = ZERO;
      for (const row of actualRows.slice().sort((a, b) => a.until - b.until)) {
        running += row.amount;
        if (running >= investment) {
          result.paybackDate = iso(row.until);
          result.paybackDateIsUpperBound = true;
          break;
        }
      }
      if (!result.paybackDate) {
        running = knownActual;
        for (const monthGroups of byMonth.values()) {
          const atEnd = monthGroups.reduce((total, group) => total + contribution(group, group.end), ZERO);
          // Search all days: staggered/ending tranches can make a month's cumulative rate non-monotone.
          for (let date = Math.max(monthGroups[0].start, cutoff + 1); date <= monthGroups[0].end; date += 1) {
            const through = monthGroups.reduce((total, group) => total + contribution(group, date), ZERO);
            if (running + through >= investment) {
              result.paybackDate = iso(date);
              result.paybackIsForecast = true;
              break;
            }
          }
          if (result.paybackDate) break;
          running += atEnd;
        }
      }
    }
    if (!result.paybackDate) warning(result, "payback_unavailable", "Atpelnīšanās datums līgumu darbības laikā nav nosakāms vai ieguldījums šajā scenārijā netiek sasniegts.");
    return result;
  } catch (cause) {
    const unavailable = resultBase(options.mode, options.cutoff);
    warning(unavailable, "unavailable", cause instanceof Error ? cause.message : "Scenārijs nav aprēķināms.");
    return unavailable;
  }
}

export function calculateScenarios(snapshot: Snapshot, cutoff: string, options: { today?: string; partnerId?: string } = {}): ScenarioResult[] {
  const modes: ScenarioMode[] = snapshot.scope === "admin" && snapshot.permissions.canAdminister ? ["current", "maximum", "plan"] : ["current", "maximum"];
  return modes.map((mode) => calculateScenario(snapshot, { ...options, mode, cutoff }));
}
