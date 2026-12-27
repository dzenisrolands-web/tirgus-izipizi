import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import type { Reservation } from "../../lib/partner-cabinet/contract";
import {
  approveProfile, cabinetDatabase, command, createLocker, createProfile, enableCabinet,
  ids, profilePayload, queryAs, reason, rpc, snapshot,
} from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); await enableCabinet(db); });
test.afterEach(async () => { await db?.close(); });
async function currentReservation(id: string) {
  const row = (await snapshot(db)).reservations.find(item => item.id === id);
  if (!row) throw new Error("Missing synthetic reservation");
  return row;
}
async function reserve(shareBps = 100, patch: Record<string, unknown> = {}) {
  await createProfile(db);
  await approveProfile(db);
  const locker = await createLocker(db, patch);
  await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps, note: "" });
  const row = (await snapshot(db, "alice")).reservations[0];
  if (!row) throw new Error("Reservation command did not create a snapshot row");
  return { locker, reservation: row };
}
async function invoice(row: Reservation) {
  await command(db, "admin", "reservation.contract", {
    id: row.id, contractNo: "SYNTHETIC-CONTRACT", contractOn: "2024-01-01",
    startOn: "2024-01-01", endOn: "2030-12-31", reason,
  }, row.revision);
  row = await currentReservation(row.id);
  await command(db, "admin", "reservation.invoice", {
    id: row.id, invoiceNo: "SYNTHETIC-INVOICE", invoiceOn: "2024-01-01", dueOn: "2024-01-15", reason,
  }, row.revision);
  return currentReservation(row.id);
}
const payment = (id: string, amountCents: string, reference: string) => ({
  id, amountCents, paidOn: "2024-01-10", reference, reason,
});

test("cents and bps price arithmetic use exact strings, including values beyond safe JS integers", async () => {
  const { reservation } = await reserve(333, { pricePerPercentCents: "9000000000000000" });
  const expectedNet = (BigInt("9000000000000000") * BigInt(333) + BigInt(50)) / BigInt(100);
  const expectedVat = (expectedNet * BigInt(2100) + BigInt(5000)) / BigInt(10000);
  expect(reservation.netCents).toBe(expectedNet.toString());
  expect(reservation.vatCents).toBe(expectedVat.toString());
  expect(reservation.grossCents).toBe((expectedNet + expectedVat).toString());
  expect(BigInt(reservation.grossCents) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
  expect(reservation.pricePerPercentCents).toBe("9000000000000000");
});

test("reservation overbooking and manual shares share the same remaining-capacity invariant", async () => {
  const { locker } = await reserve(700);
  const bob = await createProfile(db, "bob");
  await approveProfile(db, "bob");
  await expect(command(db, "bob", "reservation.create", { lockerId: locker.id, shareBps: 301 })).rejects.toBeTruthy();
  await expect(command(db, "admin", "share.add", {
    partnerId: bob.id, lockerId: locker.id, shareBps: 301, investmentCents: "100",
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-OVERSELL", reason,
  })).rejects.toBeTruthy();
  await command(db, "admin", "share.add", {
    partnerId: bob.id, lockerId: locker.id, shareBps: 300, investmentCents: "100",
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-REMAINDER", reason,
  });
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.availableBps).toBe(0);
  await expect(command(db, "bob", "reservation.create", { lockerId: locker.id, shareBps: 1 })).rejects.toBeTruthy();
});

test("ownership prevents another partner canceling a reservation; cancellation frees only its hold", async () => {
  const { locker, reservation } = await reserve(700);
  await createProfile(db, "bob");
  await expect(command(db, "bob", "reservation.cancel", { id: reservation.id }, reservation.revision)).rejects.toBeTruthy();
  expect((await snapshot(db, "bob")).reservations).toEqual([]);
  await command(db, "alice", "reservation.cancel", { id: reservation.id }, reservation.revision);
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.availableBps).toBe(1000);
});

test("expired unpaid holds release capacity but cannot become paid allocations", async () => {
  const { locker, reservation } = await reserve(1000);
  await db.query("UPDATE public.fr_reservations SET expires_at=now()-interval '1 second' WHERE id=$1", [reservation.id]);
  const expired = (await snapshot(db, "alice")).reservations.find(row => row.id === reservation.id)!;
  expect(expired.status).toBe("expired");
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.availableBps).toBe(1000);
  await expect(command(db, "admin", "reservation.contract", {
    id: expired.id, contractNo: "SYNTHETIC-EXPIRED", contractOn: "2024-01-01",
    startOn: "2024-01-01", endOn: "2030-12-31", reason,
  }, expired.revision)).rejects.toBeTruthy();
  await createProfile(db, "bob");
  await command(db, "bob", "reservation.create", { lockerId: locker.id, shareBps: 1000 });
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.availableBps).toBe(0);
});

test("the exact final remainder below the minimum step can be reserved but arbitrary smaller amounts cannot", async () => {
  await createProfile(db);
  const partner = await approveProfile(db);
  const locker = await createLocker(db, { minShareBps: 100 });
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 950, investmentCents: "100",
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-SMALL-REMAINDER", reason,
  });
  await expect(command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 25 })).rejects.toBeTruthy();
  await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 50 });
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.availableBps).toBe(0);
});

test("partial/full payments replay once, reject changed-key use and allocate exactly one share", async () => {
  const { reservation } = await reserve(100);
  let row = await invoice(reservation);
  const partialId = randomUUID(), before = row.revision;
  const part = payment(row.id, "100", "SYNTHETIC-PARTIAL");
  await command(db, "admin", "reservation.payment", part, before, partialId);
  expect((await currentReservation(row.id)).receivedCents).toBe("100");
  expect((await command(db, "admin", "reservation.payment", part, before, partialId)).replayed).toBe(true);
  await expect(command(db, "admin", "reservation.payment", { ...part, amountCents: "101" }, before, partialId)).rejects.toBeTruthy();
  row = await currentReservation(row.id);
  await expect(command(db, "admin", "reservation.payment", part, row.revision)).rejects.toMatchObject({ code: "23505" });
  expect((await currentReservation(row.id)).receivedCents).toBe("100");
  const fullId = randomUUID(), fullRevision = row.revision;
  const remaining = (BigInt(row.grossCents) - BigInt(row.receivedCents)).toString();
  const final = payment(row.id, remaining, "SYNTHETIC-FINAL");
  await command(db, "admin", "reservation.payment", final, fullRevision, fullId);
  expect((await command(db, "admin", "reservation.payment", final, fullRevision, fullId)).replayed).toBe(true);
  row = await currentReservation(row.id);
  expect(row.status).toBe("paid");
  expect(row.receivedCents).toBe(row.grossCents);
  const state = await snapshot(db);
  expect(state.payments.filter(item => item.reservationId === row.id)).toHaveLength(2);
  expect(state.shares.filter(item => item.reservationId === row.id)).toHaveLength(1);
  const notifications = (await db.query<{ request_id: string; status: string; attempts: number }>(
    "SELECT request_id::text,status,attempts FROM public.fr_notification_outbox WHERE entity_id=$1", [row.id],
  )).rows;
  expect(notifications).toHaveLength(4);
  expect(notifications.filter(item => item.request_id === partialId)).toHaveLength(1);
  expect(notifications.filter(item => item.request_id === fullId)).toHaveLength(1);
  expect(notifications.every(item => item.status === "disabled" && item.attempts === 0)).toBe(true);
  await expect(command(db, "admin", "reservation.payment", payment(row.id, "-1", "SYNTHETIC-ILLEGAL-REFUND"), row.revision)).rejects.toBeTruthy();
  expect((await snapshot(db)).shares.filter(item => item.reservationId === row.id)).toHaveLength(1);
});

test("stale revisions and failed payments leave amounts and audit unchanged", async () => {
  const { reservation } = await reserve();
  const row = await invoice(reservation);
  const before = await snapshot(db);
  await expect(command(db, "admin", "reservation.payment", payment(row.id, "1", "SYNTHETIC-STALE"), row.revision - 1)).rejects.toBeTruthy();
  await expect(command(db, "admin", "reservation.payment", payment(row.id, (BigInt(row.grossCents) + BigInt(1)).toString(), "SYNTHETIC-TOO-MUCH"), row.revision)).rejects.toBeTruthy();
  const after = await snapshot(db);
  expect(after.payments).toEqual(before.payments);
  expect(after.audit).toEqual(before.audit);
  expect(await currentReservation(row.id)).toEqual(row);
});

test("pending and suspended financial permissions are honest; existing entry suspension propagates", async () => {
  const profile = await createProfile(db);
  const locker = await createLocker(db);
  expect((await snapshot(db, "alice")).permissions.canReadFinancials).toBe(false);
  const approved = await approveProfile(db);
  expect((await snapshot(db, "alice")).permissions.canReadFinancials).toBe(true);
  await command(db, "admin", "partner.review", {
    id: profile.id, status: "suspended", idVerified: true, idMethod: "Synthetic",
    ndaSignedOn: "2020-01-01", reason,
  }, approved.revision);
  const suspended = await snapshot(db, "alice");
  expect(suspended.permissions.canReadFinancials).toBe(false);
  expect(suspended.permissions.canReserve).toBe(false);
  await expect(command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 1 })).rejects.toBeTruthy();
  if (!suspended.profile?.applicationId) throw new Error("Cabinet profile missing native application bridge");
  const native = (await db.query<{ application_status: string; membership_status: string }>(`
    SELECT a.status application_status,m.status membership_status FROM marketplace_partner_applications a
    JOIN marketplace_partner_memberships m ON m.user_id=a.user_id WHERE a.id=$1
  `, [suspended.profile.applicationId])).rows[0];
  expect(native.application_status).toBe("approved");
  expect(native.membership_status).toBe("suspended");
});

test("pending hold limit and approval-required setting apply at the database boundary", async () => {
  await createProfile(db);
  const locker = await createLocker(db);
  let state = await snapshot(db, "alice");
  expect(state.permissions.canReserve).toBe(true);
  expect(state.permissions.canReadFinancials).toBe(false);
  for (let count = 0; count < 3; count++) {
    await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 1 });
  }
  await expect(command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 1 })).rejects.toBeTruthy();
  state = await snapshot(db, "alice");
  expect(state.reservations).toHaveLength(3);
  expect(state.shares).toEqual([]);
  expect(state.earnings).toEqual([]);
  expect(state.payouts).toEqual([]);
  const settings = (await snapshot(db)).settings!;
  await command(db, "admin", "settings.save", { requireApproval: true, reason }, settings.revision);
  expect((await snapshot(db, "alice")).permissions.canReserve).toBe(false);
  await expect(command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 1 })).rejects.toBeTruthy();
});

test("monthly absent data is absent, explicit zero is valid, and invalid extras roll back everything", async () => {
  const locker = await createLocker(db);
  expect((await snapshot(db)).months.filter(row => row.lockerId === locker.id)).toHaveLength(0);
  const month = {
    lockerId: locker.id, month: "2024-02", complete: true, dataUntil: "2024-02-29",
    parcels: 0, parcelRevenueCents: "0", palletsRented: 0, palletPriceCents: "0",
    otherRevenueCents: "0", extraRows: [], note: "", reason,
  };
  await command(db, "admin", "monthly.save", month);
  const saved = (await snapshot(db)).months.find(row => row.lockerId === locker.id && row.month.startsWith("2024-02"));
  expect(saved?.totalRevenueCents).toBe("0");
  expect(saved?.complete).toBe(true);
  await expect(command(db, "admin", "monthly.save", {
    ...month, parcelRevenueCents: "999", extraRows: [{ extraId: randomUUID(), rented: 1, priceCents: "100" }],
  }, saved!.revision)).rejects.toBeTruthy();
  expect((await snapshot(db)).months.find(row => row.id === saved!.id)).toEqual(saved);
});

test("profile changes cannot choose tax/identity authority or bypass revision", async () => {
  const profile = await createProfile(db);
  await expect(command(db, "alice", "profile.save", profilePayload({ status: "approved" }), profile.revision)).rejects.toBeTruthy();
  await expect(command(db, "alice", "profile.save", profilePayload({ idVerified: true }), profile.revision)).rejects.toBeTruthy();
  await expect(command(db, "alice", "profile.save", profilePayload(), profile.revision - 1)).rejects.toBeTruthy();
  expect((await snapshot(db, "alice")).profile).toEqual(profile);
});

test("monthly revenue adds net parcels, monthly pallet prices, extras and other cents exactly once", async () => {
  const locker = await createLocker(db, { extras: [{ kind: "Synthetic extra", places: 4, priceCents: "199", active: true }] });
  const extra = (await snapshot(db)).extras.find(row => row.lockerId === locker.id);
  expect(extra).toBeTruthy();
  const payload = {
    lockerId: locker.id, month: "2024-02", complete: true, dataUntil: "2024-02-29",
    parcels: 100, parcelRevenueCents: "10000", palletsRented: 2, palletPriceCents: "1250",
    otherRevenueCents: "7", extraRows: [{ extraId: extra!.id, rented: 3, priceCents: "199" }], note: "", reason,
  };
  await command(db, "admin", "monthly.save", payload);
  const row = (await snapshot(db)).months.find(item => item.lockerId === locker.id)!;
  expect(row.storageRevenueCents).toBe("2500");
  expect(row.extrasRevenueCents).toBe("597");
  expect(row.totalRevenueCents).toBe("13104");
  await expect(command(db, "admin", "monthly.save", {
    ...payload, parcelRevenueCents: "99999", extraRows: [{ extraId: extra!.id, rented: 5, priceCents: "199" }],
  }, row.revision)).rejects.toBeTruthy();
  expect((await snapshot(db)).months.find(item => item.id === row.id)).toEqual(row);
});

test("open half-year and closed half-year missing any active month cannot generate payout", async () => {
  const partner = await createProfile(db);
  await approveProfile(db);
  const locker = await createLocker(db);
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 100, investmentCents: "100",
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-PAYOUT", reason,
  });
  await expect(command(db, "admin", "payout.generate", { year: 2024, half: 1, reason })).rejects.toBeTruthy();
  const now = new Date();
  const year = now.getUTCFullYear(), half = now.getUTCMonth() < 6 ? 1 : 2;
  await expect(command(db, "admin", "payout.generate", { year, half, reason })).rejects.toBeTruthy();
  expect((await snapshot(db)).payouts).toEqual([]);
});

test("private exports reject unconfirmed and cross-scope users", async () => {
  const installed = await db.query<{ installed: string | null }>(
    "SELECT to_regprocedure('public.fr_cabinet_export(text,jsonb,text)')::text installed",
  );
  expect(installed.rows[0].installed, "Export authorization cannot be certified when RPC is absent").not.toBeNull();
  for (const identity of ["anon", "unconfirmed", "alice", "spoof"] as const) {
    await expect(rpc(db, identity, "fr_cabinet_export", ["payouts", {}, "admin"])).rejects.toBeTruthy();
  }
});

test("legacy native review suspension removes cabinet financial and reservation permissions", async () => {
  await createProfile(db);
  const approved = await approveProfile(db);
  if (!approved.applicationId || approved.applicationRevision === null) throw new Error("Missing native application link");
  await queryAs(db, "service_role", "SELECT marketplace_partner_review($1::uuid,$2::uuid,$3::text,$4::integer,$5::text,$6::uuid)", [
    ids.admin, approved.applicationId, "suspend", approved.applicationRevision, reason, randomUUID(),
  ]);
  const state = await snapshot(db, "alice");
  expect(state.profile?.status).toBe("suspended");
  expect(state.permissions.canReadFinancials).toBe(false);
  expect(state.permissions.canReserve).toBe(false);
});

test("audit failure rolls back command mutation, receipt and all related financial records", async () => {
  const { reservation } = await reserve();
  const row = await invoice(reservation);
  const before = await snapshot(db);
  await db.exec(`
    CREATE FUNCTION fixture_reject_cabinet_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic audit failure'; END $$;
    CREATE TRIGGER fixture_reject_cabinet_audit BEFORE INSERT ON public.fr_audit
    FOR EACH ROW EXECUTE FUNCTION fixture_reject_cabinet_audit();
  `);
  const request = randomUUID(), draft = payment(row.id, "100", "SYNTHETIC-ROLLBACK");
  await expect(command(db, "admin", "reservation.payment", draft, row.revision, request)).rejects.toBeTruthy();
  const failed = await snapshot(db);
  expect(failed.payments).toEqual(before.payments);
  expect(failed.reservations).toEqual(before.reservations);
  expect(failed.shares).toEqual(before.shares);
  expect(failed.audit).toEqual(before.audit);
  await db.exec("DROP TRIGGER fixture_reject_cabinet_audit ON public.fr_audit");
  expect((await command(db, "admin", "reservation.payment", draft, row.revision, request)).replayed).toBe(false);
  expect((await currentReservation(row.id)).receivedCents).toBe("100");
});

test("required raw money/count fields reject omission rather than fabricating accounting zero", async () => {
  const partner = await createProfile(db);
  const locker = await createLocker(db);
  const monthly: Record<string, unknown> = {
    lockerId: locker.id, month: "2024-02", complete: true, dataUntil: "2024-02-29",
    parcels: 0, parcelRevenueCents: "0", palletsRented: 0, palletPriceCents: "0",
    otherRevenueCents: "0", extraRows: [], note: "", reason,
  };
  for (const key of ["parcels", "parcelRevenueCents"]) {
    const missing = { ...monthly };
    delete missing[key];
    await expect(command(db, "admin", "monthly.save", missing)).rejects.toMatchObject({ code: "P3001" });
  }
  await expect(command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 100,
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-MISSING-INVESTMENT", reason,
  })).rejects.toMatchObject({ code: "P3001" });
  expect((await snapshot(db)).months).toEqual([]);
  expect((await snapshot(db)).shares).toEqual([]);
});

test("active extras require explicit data even when their actual monthly revenue is zero", async () => {
  const locker = await createLocker(db, { extras: [{ kind: "Synthetic required extra", places: 2, priceCents: "199", active: true }] });
  const extra = (await snapshot(db)).extras.find(row => row.lockerId === locker.id)!;
  const monthly = {
    lockerId: locker.id, month: "2024-02", complete: true, dataUntil: "2024-02-29",
    parcels: 0, parcelRevenueCents: "0", palletsRented: 0, palletPriceCents: "0",
    otherRevenueCents: "0", extraRows: [] as Array<{ extraId: string; rented: number; priceCents: string }>, note: "", reason,
  };
  await expect(command(db, "admin", "monthly.save", monthly)).rejects.toMatchObject({ code: "P3006" });
  expect((await snapshot(db)).months).toEqual([]);
  await command(db, "admin", "monthly.save", {
    ...monthly, extraRows: [{ extraId: extra.id, rented: 0, priceCents: "199" }],
  });
  expect((await snapshot(db)).months[0].totalRevenueCents).toBe("0");
});

test("identity-significant profile edits reset ID/NDA review before financial bindings exist", async () => {
  await createProfile(db);
  const approved = await approveProfile(db);
  await command(db, "alice", "profile.save", profilePayload({ fullName: "Changed synthetic legal identity" }), approved.revision);
  const changed = await snapshot(db, "alice");
  expect(changed.profile?.idVerified).toBe(false);
  expect(changed.profile?.ndaSignedOn).toBeNull();
  expect(changed.permissions.canReadFinancials).toBe(false);
});

test("identity-significant self edits cannot silently rewrite an existing binding share", async () => {
  await createProfile(db);
  const partner = await approveProfile(db);
  const locker = await createLocker(db);
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 100, investmentCents: "10000",
    startOn: "2024-01-01", endOn: "2030-12-31", contractNo: "SYNTHETIC-IDENTITY-BINDING", reason,
  });
  const before = await snapshot(db, "alice");
  await expect(command(db, "alice", "profile.save", profilePayload({ fullName: "Unreviewed replacement identity" }), before.profile!.revision)).rejects.toMatchObject({ code: "P3002" });
  const after = await snapshot(db, "alice");
  expect(after.profile).toEqual(before.profile);
  expect(after.shares).toEqual(before.shares);
});
