import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProfile, cabinetDatabase, command, createLocker, createProfile, enableCabinet,
  ids, queryAs, reason, rpc, snapshot, syntheticIban,
} from "./harness";

type ExportRows = { report: string; rows: Array<Array<string | null>> };
let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); await enableCabinet(db); });
test.afterEach(async () => { await db?.close(); });
const report = (identity: "alice" | "bob" | "admin", name: string, query = {}, scope = identity === "admin" ? "admin" : "partner") =>
  rpc<ExportRows>(db, identity, "fr_cabinet_export", [name, query, scope]);
async function fixture() {
  const alice = await createProfile(db, "alice", { iban: syntheticIban("11") });
  const bob = await createProfile(db, "bob", { fullName: "Private Bob", iban: syntheticIban("22") });
  await approveProfile(db);
  await approveProfile(db, "bob");
  const locker = await createLocker(db, { planDailyParcels: 456, planOtherCents: "1234567" });
  for (const [partnerId, shareBps, contractNo] of [
    [alice.id, 100, "SYNTHETIC-ALICE-PRIVATE"], [bob.id, 200, "SYNTHETIC-BOB-PRIVATE"],
  ] as const) {
    await command(db, "admin", "share.add", {
      partnerId, lockerId: locker.id, shareBps, investmentCents: "10000",
      startOn: "2024-01-01", endOn: "2024-12-31", contractNo, reason,
    });
  }
  for (let month = 1; month <= 6; month++) {
    const key = `2024-${String(month).padStart(2, "0")}`;
    await command(db, "admin", "monthly.save", {
      lockerId: locker.id, month: key, complete: true,
      dataUntil: `${key}-${new Date(Date.UTC(2024, month, 0)).getUTCDate()}`,
      parcels: 10, parcelRevenueCents: "100000", palletsRented: 0,
      palletPriceCents: "0", otherRevenueCents: "0", extraRows: [], note: "", reason,
    });
  }
  return { alice, bob, locker };
}

test("financial exports contain only JWT owner rows and canonical string cents, never another partner or plan", async () => {
  const { alice, bob } = await fixture();
  const registry = await report("alice", "registry", { year: "2024" });
  expect(registry.rows).toHaveLength(1);
  expect(registry.rows[0][1]).toBe(alice.id);
  expect(JSON.stringify(registry)).not.toContain(bob.id);
  expect(JSON.stringify(registry)).not.toContain("SYNTHETIC-BOB-PRIVATE");
  const monthly = await report("alice", "monthly", { month: "2024-02" });
  expect(monthly.rows).toHaveLength(1);
  expect(monthly.rows[0][6]).toBe("1000");
  for (const field of ["planDailyParcels", "planOtherCents", "1234567", "bob@cabinet.invalid", syntheticIban("22")]) {
    expect(JSON.stringify(monthly)).not.toContain(field);
  }
  for (const row of [...registry.rows, ...monthly.rows]) {
    expect(row.every(value => value === null || typeof value === "string")).toBe(true);
  }
  await expect(report("alice", "partners")).rejects.toMatchObject({ code: "P3003" });
  await expect(report("alice", "registry", { userId: ids.bob })).rejects.toMatchObject({ code: "P3001" });
  expect((await report("admin", "partners")).rows).toHaveLength(2);
});

test("partner payout export redacts full bank accounts while permitted admin report contains snapshot account", async () => {
  const { alice, bob } = await fixture();
  let profile = (await snapshot(db, "alice")).profile!;
  await command(db, "admin", "partner.bank.verify", { id: profile.id, bankRevision: profile.bankRevision, reason }, profile.revision);
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  const payout = (await snapshot(db)).payouts.find(row => row.partnerId === alice.id)!;
  await command(db, "admin", "payout.approve", { id: payout.id, reason }, payout.revision);
  const partner = await report("alice", "payouts", { year: "2024" });
  expect(partner.rows).toHaveLength(1);
  expect(partner.rows[0][1]).toBe(alice.id);
  expect(partner.rows[0][12]).toBeNull();
  expect(JSON.stringify(partner)).not.toContain(bob.id);
  expect(JSON.stringify(partner)).not.toContain(syntheticIban("11"));
  const admin = await report("admin", "payouts", { year: "2024" });
  expect(admin.rows.find(row => row[1] === alice.id)?.[12]).toBe(syntheticIban("11"));
  profile = (await snapshot(db, "alice")).profile!;
  await command(db, "admin", "partner.review", {
    id: profile.id, status: "suspended", idVerified: true, idMethod: "Synthetic",
    ndaSignedOn: "2020-01-01", reason,
  }, profile.revision);
  await expect(report("alice", "payouts", { year: "2024" })).rejects.toMatchObject({ code: "P3003" });
});

test("own reservation export survives suspension with private contract/invoice fields redacted", async () => {
  await createProfile(db);
  await approveProfile(db);
  const locker = await createLocker(db);
  await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 100 });
  let reservation = (await snapshot(db, "alice")).reservations[0];
  await command(db, "admin", "reservation.contract", {
    id: reservation.id, contractNo: "SYNTHETIC-CONTRACT-SECRET", contractOn: "2024-01-01",
    startOn: "2024-01-01", endOn: "2030-12-31", reason,
  }, reservation.revision);
  reservation = (await snapshot(db)).reservations.find(row => row.id === reservation.id)!;
  await command(db, "admin", "reservation.invoice", {
    id: reservation.id, invoiceNo: "SYNTHETIC-INVOICE-SECRET", invoiceOn: "2024-01-01", dueOn: "2024-01-15", reason,
  }, reservation.revision);
  expect(JSON.stringify(await report("alice", "reservations"))).toContain("SYNTHETIC-CONTRACT-SECRET");
  const profile = (await snapshot(db, "alice")).profile!;
  await command(db, "admin", "partner.review", {
    id: profile.id, status: "suspended", idVerified: true, idMethod: "Synthetic",
    ndaSignedOn: "2020-01-01", reason,
  }, profile.revision);
  const redacted = await report("alice", "reservations");
  expect(redacted.rows).toHaveLength(1);
  expect(redacted.rows[0][10]).toBe("");
  expect(redacted.rows[0][11]).toBe("");
  expect(JSON.stringify(redacted)).not.toContain("SYNTHETIC-CONTRACT-SECRET");
  expect(JSON.stringify(redacted)).not.toContain("SYNTHETIC-INVOICE-SECRET");
  await createProfile(db, "bob");
  expect((await report("bob", "reservations")).rows).toEqual([]);
});

test("successful export audits row count only and failed audit prevents a successful export response", async () => {
  await createProfile(db);
  const before = (await snapshot(db)).audit.length;
  await report("admin", "partners");
  const audits = (await snapshot(db)).audit;
  expect(audits.length).toBe(before + 1);
  const exported = audits.find(row => row.action === "export:partners")!;
  expect(exported.detail).toMatchObject({ rowCount: 1 });
  expect(JSON.stringify(exported)).not.toContain("alice@cabinet.invalid");
  await db.exec(`
    CREATE FUNCTION fixture_reject_export_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic export audit failure'; END $$;
    CREATE TRIGGER fixture_reject_export_audit BEFORE INSERT ON public.fr_audit FOR EACH ROW
      EXECUTE FUNCTION fixture_reject_export_audit();
  `);
  await expect(report("admin", "partners")).rejects.toBeTruthy();
  expect((await queryAs(db, "alice", "SELECT public.fr_is_admin() value")).rows[0].value).toBe(false);
});

test("partner, reservation and registry export search/entity filters narrow results without bypassing JWT ownership", async () => {
  const { alice, bob, locker } = await fixture();
  expect((await report("admin", "partners", { search: "Private Bob" })).rows.map(row => row[0])).toEqual([bob.id]);
  expect((await report("admin", "partners", { entityId: alice.id })).rows.map(row => row[0])).toEqual([alice.id]);
  expect((await report("admin", "partners", { entityId: alice.id, search: "Private Bob" })).rows).toEqual([]);
  const shares = (await snapshot(db)).shares;
  const aliceShare = shares.find(row => row.partnerId === alice.id)!;
  const bobShare = shares.find(row => row.partnerId === bob.id)!;
  expect((await report("admin", "registry", { search: "ALICE-PRIVATE" })).rows.map(row => row[0])).toEqual([aliceShare.id]);
  expect((await report("admin", "registry", { entityId: bobShare.id })).rows.map(row => row[0])).toEqual([bobShare.id]);
  expect((await report("alice", "registry", { entityId: bobShare.id })).rows).toEqual([]);
  await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 100 });
  await command(db, "bob", "reservation.create", { lockerId: locker.id, shareBps: 100 });
  const reservations = (await snapshot(db)).reservations;
  const aliceReservation = reservations.find(row => row.partnerId === alice.id)!;
  const bobReservation = reservations.find(row => row.partnerId === bob.id)!;
  expect((await report("admin", "reservations", { search: aliceReservation.number })).rows.map(row => row[0])).toEqual([aliceReservation.id]);
  expect((await report("admin", "reservations", { entityId: bobReservation.id })).rows.map(row => row[0])).toEqual([bobReservation.id]);
  expect((await report("alice", "reservations", { entityId: bobReservation.id })).rows).toEqual([]);
});

test("monthly and payout entity/half filters narrow actual rows and retain cross-owner isolation", async () => {
  const { alice, bob, locker } = await fixture();
  const month = (await snapshot(db)).months.find(row => row.month === "2024-02")!;
  expect((await report("admin", "monthly", { entityId: month.id })).rows.map(row => row[0])).toEqual([month.id]);
  expect((await report("admin", "monthly", { entityId: locker.id })).rows).toHaveLength(6);
  expect((await report("alice", "monthly", { entityId: locker.id, month: "2024-02" })).rows).toHaveLength(1);
  expect((await report("admin", "monthly", { year: "2024", half: "2" })).rows).toEqual([]);
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  const payouts = (await snapshot(db)).payouts;
  const alicePayout = payouts.find(row => row.partnerId === alice.id)!;
  const bobPayout = payouts.find(row => row.partnerId === bob.id)!;
  expect((await report("admin", "payouts", { entityId: alicePayout.id })).rows.map(row => row[0])).toEqual([alicePayout.id]);
  expect((await report("alice", "payouts", { entityId: bobPayout.id })).rows).toEqual([]);
  expect((await report("alice", "payouts", { year: "2024", half: "1" })).rows.map(row => row[0])).toEqual([alicePayout.id]);
  expect((await report("alice", "payouts", { year: "2024", half: "2" })).rows).toEqual([]);
});

test("unfiltered own registry export includes a future contract while explicit historical periods exclude it", async () => {
  await createProfile(db);
  const partner = await approveProfile(db);
  const locker = await createLocker(db);
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 100, investmentCents: "10000",
    startOn: "2099-01-01", endOn: "2099-12-31", contractNo: "SYNTHETIC-FUTURE-OWNED", reason,
  });
  const exported = await report("alice", "registry");
  expect(exported.rows).toHaveLength(1);
  expect(exported.rows[0][7]).toBe("SYNTHETIC-FUTURE-OWNED");
  expect((await report("alice", "registry", { year: "2024" })).rows).toEqual([]);
  await expect(report("bob", "registry")).rejects.toMatchObject({ code: "P3003" });
});
