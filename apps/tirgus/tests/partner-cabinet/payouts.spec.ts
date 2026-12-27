import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import type { Payout, Snapshot } from "../../lib/partner-cabinet/contract";
import {
  approveProfile, cabinetDatabase, command, createLocker, createProfile, enableCabinet,
  profilePayload, reason, rpc, snapshot, syntheticIban,
} from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); await enableCabinet(db); });
test.afterEach(async () => { await db?.close(); });
async function historical() {
  return rpc<Snapshot>(db, "admin", "fr_cabinet_snapshot", ["admin", { year: "2024", month: "2024-02" }]);
}
async function setup(shareBps = 1000, startOn = "2024-01-01", endOn = "2024-12-31") {
  await createProfile(db, "alice", { iban: syntheticIban("1") });
  const partner = await approveProfile(db);
  await command(db, "admin", "partner.bank.verify", { id: partner.id, bankRevision: partner.bankRevision, reason }, partner.revision);
  const locker = await createLocker(db, { shareTotalBps: 2000 });
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps, investmentCents: "10000",
    startOn, endOn, contractNo: "SYNTHETIC-HISTORICAL", reason,
  });
  return { partner, locker };
}
async function saveMonth(lockerId: string, month: number, revenue = "100000", complete = true, expectedRevision = 0) {
  const last = new Date(Date.UTC(2024, month, 0)).getUTCDate();
  const key = `2024-${String(month).padStart(2, "0")}`;
  await command(db, "admin", "monthly.save", {
    lockerId, month: key, complete, dataUntil: `${key}-${complete ? last : 15}`,
    parcels: 10, parcelRevenueCents: revenue, palletsRented: 0, palletPriceCents: "0",
    otherRevenueCents: "0", extraRows: [], note: "", reason,
  }, expectedRevision);
}
async function currentPayout(id: string) {
  const row = (await snapshot(db)).payouts.find(item => item.id === id);
  if (!row) throw new Error("Missing synthetic payout");
  return row;
}
async function approveAndPay(row: Payout) {
  await command(db, "admin", "payout.approve", { id: row.id, reason }, row.revision);
  row = await currentPayout(row.id);
  await command(db, "admin", "payout.paid", {
    id: row.id, paidOn: "2025-01-15", reference: "SYNTHETIC-PAID", partnerInvoiceNo: "SYNTHETIC-DOC", reason,
  }, row.revision);
  return currentPayout(row.id);
}

test("leap February partial-month earnings prorate actual calendar days", async () => {
  const { partner, locker } = await setup(1000, "2024-02-15", "2024-02-29");
  await saveMonth(locker.id, 2, "290000");
  const earnings = (await historical()).earnings.filter(row => row.partnerId === partner.id && row.month.startsWith("2024-02"));
  expect(earnings).toHaveLength(1);
  expect(earnings[0].partnerRevenueCents).toBe("15000");
});

test("provisional mid-month ownership uses active days within the observed reporting interval", async () => {
  const { partner, locker } = await setup(1000, "2024-02-10", "2024-02-29");
  await saveMonth(locker.id, 2, "145000", false);
  const earnings = (await historical()).earnings.filter(row => row.partnerId === partner.id && row.month.startsWith("2024-02"));
  expect(earnings).toHaveLength(1);
  expect(earnings[0].complete).toBe(false);
  expect(earnings[0].partnerRevenueCents).toBe("5800");
});

test("each share tranche has its own active dates and combines before deterministic final rounding", async () => {
  const { partner, locker } = await setup(500, "2024-02-01", "2024-02-29");
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 500, investmentCents: "10000",
    startOn: "2024-02-15", endOn: "2024-02-29", contractNo: "SYNTHETIC-TRANCHE-2", reason,
  });
  await saveMonth(locker.id, 2, "290000");
  const earnings = (await historical()).earnings.filter(row => row.partnerId === partner.id && row.month.startsWith("2024-02"));
  const total = earnings.reduce((sum, row) => sum + BigInt(row.partnerRevenueCents), BigInt(0));
  expect(total.toString()).toBe("22000");
});

test("incomplete observed revenue preview is provisional and does not double prorate month progress", async () => {
  const { partner, locker } = await setup(1000, "2024-02-01", "2024-02-29");
  await saveMonth(locker.id, 2, "145000", false);
  const earnings = (await historical()).earnings.filter(row => row.partnerId === partner.id && row.month.startsWith("2024-02"));
  expect(earnings).toHaveLength(1);
  expect(earnings[0].complete).toBe(false);
  expect(earnings[0].partnerRevenueCents).toBe("14500");
});

test("incomplete active month blocks a closed half-year even when all six rows exist", async () => {
  const { locker } = await setup();
  for (let month = 1; month <= 6; month++) await saveMonth(locker.id, month, "100000", month !== 2);
  await expect(command(db, "admin", "payout.generate", { year: 2024, half: 1, reason })).rejects.toBeTruthy();
  expect((await snapshot(db)).payouts).toEqual([]);
});

test("fractional cents from simultaneous tranches round once after combining their rational amounts", async () => {
  const { partner, locker } = await setup(1, "2024-02-01", "2024-02-29");
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 1, investmentCents: "100",
    startOn: "2024-02-01", endOn: "2024-02-29", contractNo: "SYNTHETIC-ROUNDING", reason,
  });
  await saveMonth(locker.id, 2, "2500");
  const earnings = (await historical()).earnings.filter(row => row.partnerId === partner.id && row.month.startsWith("2024-02"));
  expect(earnings.reduce((sum, row) => sum + BigInt(row.partnerRevenueCents), BigInt(0)).toString()).toBe("1");
});

test("later paid half-year never hides older unpaid debt", async () => {
  const { locker } = await setup();
  for (let month = 1; month <= 12; month++) await saveMonth(locker.id, month);
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  const earlier = (await snapshot(db)).payouts.find(row => row.periodStart.startsWith("2024-01"));
  expect(earlier?.amountCents).toBe("60000");
  await command(db, "admin", "payout.generate", { year: 2024, half: 2, reason });
  const later = (await snapshot(db)).payouts.find(row => row.periodStart.startsWith("2024-07"));
  expect(later).toBeTruthy();
  await approveAndPay(later!);
  const state = await snapshot(db, "alice");
  expect(state.payouts.find(row => row.id === earlier!.id)).toMatchObject({ status: "draft", amountCents: "60000" });
  expect(state.payouts.find(row => row.id === later!.id)?.status).toBe("paid");
});

test("bank changes invalidate unpaid approval; paid bank/VAT snapshots and source rows stay immutable", async () => {
  const { locker } = await setup();
  for (let month = 1; month <= 6; month++) await saveMonth(locker.id, month);
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  let row = (await snapshot(db)).payouts.find(item => item.periodStart.startsWith("2024-01"))!;
  await command(db, "admin", "payout.approve", { id: row.id, reason }, row.revision);
  row = await currentPayout(row.id);
  const originalBank = row.maskedIban;
  let partner = (await snapshot(db, "alice")).profile!;
  await command(db, "alice", "profile.save", profilePayload({ iban: syntheticIban("2"), vatPayer: true, vatNo: "LV40000000000" }), partner.revision);
  row = await currentPayout(row.id);
  expect(row.bankValid).toBe(false);
  await expect(command(db, "admin", "payout.paid", {
    id: row.id, paidOn: "2025-01-15", reference: "SYNTHETIC-STALE-BANK", reason,
  }, row.revision)).rejects.toBeTruthy();
  partner = (await snapshot(db, "alice")).profile!;
  await command(db, "admin", "partner.bank.verify", { id: partner.id, bankRevision: partner.bankRevision, reason }, partner.revision);
  row = await currentPayout(row.id);
  const paid = await approveAndPay(row);
  expect(paid.maskedIban).not.toBe(originalBank);
  expect(paid.vatBps).toBe(2100);
  const sourceTax = (await db.query<{ tax_snapshot: Record<string, unknown> }>(
    "SELECT tax_snapshot FROM public.fr_payouts WHERE id=$1", [paid.id],
  )).rows[0].tax_snapshot;
  partner = (await snapshot(db, "alice")).profile!;
  await command(db, "alice", "profile.save", profilePayload({
    iban: syntheticIban("2"), vatPayer: false, vatNo: "",
  }), partner.revision);
  const lines = (await snapshot(db)).payoutLines.filter(line => line.payoutId === paid.id);
  const month = (await historical()).months.find(item => item.lockerId === locker.id && item.month.startsWith("2024-02"))!;
  await saveMonth(locker.id, 2, "200000", true, month.revision);
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  const after = await snapshot(db);
  expect(after.payouts.find(item => item.id === paid.id)).toEqual(paid);
  expect(after.payoutLines.filter(line => line.payoutId === paid.id)).toEqual(lines);
  const adjustment = after.payouts.find(item => item.kind === "adjustment" && item.amountCents === "10000");
  expect(adjustment).toMatchObject({ status: "draft", vatBps: 2100, vatCents: "2100", grossCents: "12100" });
  const adjustmentTax = (await db.query<{ tax_snapshot: Record<string, unknown> }>(
    "SELECT tax_snapshot FROM public.fr_payouts WHERE id=$1", [adjustment!.id],
  )).rows[0].tax_snapshot;
  expect(adjustmentTax).toEqual(sourceTax);
  await command(db, "admin", "payout.approve", { id: adjustment!.id, reason }, adjustment!.revision);
  expect((await currentPayout(adjustment!.id)).vatBps).toBe(2100);
  await expect(command(db, "admin", "payout.approve", { id: paid.id, reason }, paid.revision)).rejects.toBeTruthy();
});
