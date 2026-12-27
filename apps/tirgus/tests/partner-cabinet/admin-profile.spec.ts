import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import type { Profile, Snapshot } from "../../lib/partner-cabinet/contract";
import {
  approveProfile, cabinetDatabase, command, createLocker, createProfile, enableCabinet,
  ids, queryAs, reason, rpc, snapshot, syntheticIban,
} from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); await enableCabinet(db); });
test.afterEach(async () => { await db?.close(); });
async function profiles() {
  return (await rpc<Snapshot>(db, "admin", "fr_cabinet_snapshot", ["admin", { view: "partners" }])).profiles;
}
async function current(id: string) {
  const row = (await profiles()).find(item => item.id === id);
  if (!row) throw new Error("Synthetic admin profile missing");
  return row;
}
function reviewBody(row: Profile, patch: Record<string, unknown> = {}) {
  return {
    id: row.id, status: row.status, idVerified: row.idVerified, idMethod: row.idMethod,
    ndaSignedOn: row.ndaSignedOn, reason, ...patch,
  };
}
async function review(row: Profile, patch: Record<string, unknown> = {}) {
  await command(db, "admin", "partner.review", reviewBody(row, patch), row.revision);
  return current(row.id);
}
async function offline() {
  await command(db, "admin", "partner.add", {
    email: "offline-company@cabinet.invalid", fullName: "Synthetic offline contact",
    phone: "", partnerType: "person", companyName: "", companyRegNo: "", reason,
  });
  return (await profiles()).find(row => row.email === "offline-company@cabinet.invalid")!;
}
const legal = () => ({
  email: "offline-reviewed@cabinet.invalid",
  fullName: "Synthetic offline legal contact", phone: "+37120000000", city: "Synthetic city",
  partnerType: "company", companyName: "Synthetic Company", companyRegNo: "SYNTHETIC-REG-001",
  address: "Synthetic legal address 1", vatPayer: true, vatNo: "LV00000000000", iban: syntheticIban("701"),
});
async function verify(row: Profile) {
  await command(db, "admin", "partner.bank.verify", { id: row.id, bankRevision: row.bankRevision, reason }, row.revision);
  return current(row.id);
}
async function approvedOffline() {
  let row = await offline();
  row = await review(row, {
    ...legal(), status: "approved", idVerified: true, idMethod: "Synthetic offline document review", ndaSignedOn: "2024-01-01",
  });
  return verify(row);
}
async function preparePayout(partnerId: string) {
  const locker = await createLocker(db);
  await command(db, "admin", "share.add", {
    partnerId, lockerId: locker.id, shareBps: 100, investmentCents: "10000",
    startOn: "2024-01-01", endOn: "2024-06-30", contractNo: "SYNTHETIC-OFFLINE-CONTRACT", reason,
  });
  for (let month = 1; month <= 6; month++) {
    const key = `2024-${String(month).padStart(2, "0")}`;
    await command(db, "admin", "monthly.save", {
      lockerId: locker.id, month: key, complete: true,
      dataUntil: `${key}-${new Date(Date.UTC(2024, month, 0)).getUTCDate()}`,
      parcels: 100, parcelRevenueCents: "100000", palletsRented: 0,
      palletPriceCents: "0", otherRevenueCents: "0", extraRows: [], reason,
    });
  }
  await command(db, "admin", "payout.generate", { year: 2024, half: 1, reason });
  return (await snapshot(db)).payouts.find(row => row.partnerId === partnerId)!;
}

test("offline admin-entered legal/bank profile reaches payout approval with stable UUID and no forced Auth signup", async () => {
  const beforeUsers = (await db.query<{ count: number }>("SELECT count(*)::int count FROM auth.users")).rows[0].count;
  let row = await offline();
  const stableId = row.id;
  for (const incomplete of [{ ...legal(), address: "" }, { ...legal(), vatNo: "" }]) {
    await expect(review(row, {
      ...incomplete, status: "approved", idVerified: true, idMethod: "Synthetic review", ndaSignedOn: "2024-01-01",
    })).rejects.toMatchObject({ code: "P3001" });
    expect(await current(row.id)).toEqual(row);
  }
  row = await review(row, legal());
  expect(row).toMatchObject({ id: stableId, email: "offline-reviewed@cabinet.invalid", partnerType: "company", iban: syntheticIban("701"), bankRevision: 1, bankVerifiedRevision: null });
  row = await review(row, { status: "approved", idVerified: true, idMethod: "Synthetic review", ndaSignedOn: "2024-01-01" });
  const payout = await preparePayout(row.id);
  await expect(command(db, "admin", "payout.approve", { id: payout.id, reason }, payout.revision)).rejects.toMatchObject({ code: "P3003" });
  row = await verify(row);
  await command(db, "admin", "payout.approve", { id: payout.id, reason }, payout.revision);
  expect((await snapshot(db)).payouts.find(item => item.id === payout.id)).toMatchObject({
    partnerId: stableId, status: "approved", amountCents: "6000", vatCents: "1260", grossCents: "7260",
  });
  expect((await db.query<{ auth_user_id: string | null }>("SELECT auth_user_id FROM fr_partners WHERE id=$1", [stableId])).rows[0].auth_user_id).toBeNull();
  expect((await db.query<{ count: number }>("SELECT count(*)::int count FROM auth.users")).rows[0].count).toBe(beforeUsers);
  expect((await db.query<{ count: number }>("SELECT count(*)::int count FROM marketplace_partner_applications")).rows[0].count).toBe(0);
  expect(row.id).toBe(stableId);
});

test("blank admin IBAN and old partial review body preserve fields and verified bank; prebinding legal change invalidates verification", async () => {
  const verified = await approvedOffline();
  let row = await review(verified, { iban: "" });
  for (const key of ["email", "fullName", "phone", "city", "partnerType", "companyName", "companyRegNo", "address",
    "vatPayer", "vatNo", "iban", "bankRevision", "bankVerifiedRevision", "bankChangedAt"] as const) {
    expect(row[key], key).toEqual(verified[key]);
  }
  const beforePartial = row;
  await command(db, "admin", "partner.review", reviewBody(row), row.revision);
  row = await current(row.id);
  for (const key of ["email", "fullName", "phone", "city", "partnerType", "companyName", "companyRegNo", "address",
    "vatPayer", "vatNo", "iban", "bankRevision", "bankVerifiedRevision"] as const) expect(row[key], key).toEqual(beforePartial[key]);
  row = await review(row, { companyRegNo: "SYNTHETIC-REG-002" });
  expect(row.iban).toBe(verified.iban);
  expect(row.bankRevision).toBe(verified.bankRevision + 1);
  expect(row.bankVerifiedRevision).toBeNull();
});

test("admin bank change unverifies the current profile but cannot rewrite a paid recipient snapshot", async () => {
  let row = await approvedOffline();
  let payout = await preparePayout(row.id);
  await command(db, "admin", "payout.approve", { id: payout.id, reason }, payout.revision);
  payout = (await snapshot(db)).payouts.find(item => item.id === payout.id)!;
  await command(db, "admin", "payout.paid", {
    id: payout.id, paidOn: "2024-07-15", reference: "SYNTHETIC-OFFLINE-PAID", partnerInvoiceNo: "SYNTHETIC-OFFLINE-DOC", reason,
  }, payout.revision);
  const paid = (await snapshot(db)).payouts.find(item => item.id === payout.id)!;
  const stored = (await db.query<{ recipient_snapshot: unknown; tax_snapshot: unknown }>(
    "SELECT recipient_snapshot,tax_snapshot FROM fr_payouts WHERE id=$1", [payout.id],
  )).rows[0];
  const oldBankRevision = row.bankRevision;
  row = await review(row, { iban: syntheticIban("702") });
  expect(row.bankRevision).toBe(oldBankRevision + 1);
  expect(row.bankVerifiedRevision).toBeNull();
  expect(row.iban).toBe(syntheticIban("702"));
  expect((await snapshot(db)).payouts.find(item => item.id === payout.id)).toEqual(paid);
  expect((await db.query("SELECT recipient_snapshot,tax_snapshot FROM fr_payouts WHERE id=$1", [payout.id])).rows[0]).toEqual(stored);
});

test("linked email changes, bound legal transfers, foreign Auth IDs and ordinary partner admin calls reject atomically", async () => {
  await createProfile(db);
  const row = await approveProfile(db);
  const locker = await createLocker(db);
  await command(db, "admin", "share.add", {
    partnerId: row.id, lockerId: locker.id, shareBps: 100, investmentCents: "10000",
    startOn: "2024-01-01", endOn: "2024-06-30", contractNo: "SYNTHETIC-BOUND-IDENTITY", reason,
  });
  const before = await snapshot(db);
  for (const [patch, code] of [
    [{ email: "different@cabinet.invalid" }, "P3002"],
    [{ fullName: "Different legal person" }, "P3002"],
    [{ auth_user_id: ids.bob }, "P3001"],
    [{ userId: ids.bob }, "P3001"],
  ] as const) {
    await expect(command(db, "admin", "partner.review", reviewBody(row, patch), row.revision)).rejects.toMatchObject({ code });
    expect(await snapshot(db)).toEqual(before);
  }
  await expect(command(db, "alice", "partner.review", reviewBody(row), row.revision)).rejects.toMatchObject({ code: "P3003" });
  expect(await snapshot(db)).toEqual(before);
});

test("financial review reason stays in private audit while native bridge publishes only generic decision text", async () => {
  const row = await createProfile(db);
  const privateReason = "PRIVATE-FINANCIAL-REVIEW-SYNTHETIC-NOT-PUBLIC";
  const reviewed = await review(row, {
    status: "approved", idVerified: true, idMethod: "Synthetic review", ndaSignedOn: "2024-01-01", reason: privateReason,
  });
  const native = (await db.query<{ decision_reason: string }>(
    "SELECT decision_reason FROM marketplace_partner_applications WHERE user_id=$1", [ids.alice],
  )).rows[0];
  expect(native.decision_reason).toBe("Partnera pieteikums apstiprināts.");
  expect(JSON.stringify(native)).not.toContain(privateReason);
  expect((await snapshot(db)).audit.some(event => event.action === "partner.review" && event.detail.reason === privateReason)).toBe(true);
  expect(JSON.stringify(await snapshot(db, "alice"))).not.toContain(privateReason);
  const publicReason = "Public legacy decision fixture";
  await queryAs(db, "service_role", "SELECT marketplace_partner_review($1::uuid,$2::uuid,'suspend',$3::integer,$4::text,$5::uuid)", [
    ids.admin, reviewed.applicationId, reviewed.applicationRevision, publicReason, randomUUID(),
  ]);
  expect((await db.query<{ decision_reason: string }>(
    "SELECT decision_reason FROM marketplace_partner_applications WHERE user_id=$1", [ids.alice],
  )).rows[0].decision_reason).toBe(publicReason);
});
