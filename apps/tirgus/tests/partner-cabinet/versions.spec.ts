import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import type { Monthly } from "../../lib/partner-cabinet/contract";
import { cabinetDatabase, command, createLocker, enableCabinet, ids, reason, snapshot } from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); await enableCabinet(db); });
test.afterEach(async () => { await db?.close(); });
async function versions(monthlyId: string) {
  return (await db.query<{ revision: number; snapshot: Monthly; actor_id: string; request_id: string }>(
    "SELECT revision,snapshot,actor_id::text,request_id::text FROM public.fr_monthly_versions WHERE monthly_id=$1 ORDER BY revision",
    [monthlyId],
  )).rows;
}
async function monthlyFixture() {
  const locker = await createLocker(db, { extras: [{ kind: "Synthetic version extra", places: 3, priceCents: "201", active: true }] });
  const extra = (await snapshot(db)).extras.find(row => row.lockerId === locker.id)!;
  const payload = {
    lockerId: locker.id, month: "2024-02", complete: true, dataUntil: "2024-02-29",
    parcels: 101, parcelRevenueCents: "10005", palletsRented: 1, palletPriceCents: "1234",
    otherRevenueCents: "7", extraRows: [{ extraId: extra.id, rented: 1, priceCents: "201" }],
    note: "Synthetic exact source version", reason,
  };
  const request = randomUUID();
  await command(db, "admin", "monthly.save", payload, 0, request);
  const month = (await snapshot(db)).months.find(row => row.lockerId === locker.id)!;
  return { payload, month, request };
}

test("monthly versions preserve each exact cents/extras source snapshot and actor/request provenance", async () => {
  const { payload, month, request } = await monthlyFixture();
  const first = await versions(month.id);
  expect(first).toHaveLength(1);
  expect(first[0]).toEqual({ revision: month.revision, snapshot: month, actor_id: ids.admin, request_id: request });
  const secondRequest = randomUUID();
  await command(db, "admin", "monthly.save", {
    ...payload, parcels: 202, parcelRevenueCents: "20005", palletsRented: 2,
    extraRows: [{ ...payload.extraRows[0], rented: 2, priceCents: "301" }],
  }, month.revision, secondRequest);
  const current = (await snapshot(db)).months.find(row => row.id === month.id)!;
  const saved = await versions(month.id);
  expect(saved).toHaveLength(2);
  expect(saved[0]).toEqual(first[0]);
  expect(saved[1]).toEqual({ revision: current.revision, snapshot: current, actor_id: ids.admin, request_id: secondRequest });
  expect(saved[0].snapshot.totalRevenueCents).toBe("11447");
  expect(saved[1].snapshot.totalRevenueCents).toBe("23082");
});

test("monthly versions are append-only even for database owner and replay does not append another version", async () => {
  const { payload, month, request } = await monthlyFixture();
  const before = await versions(month.id);
  expect((await command(db, "admin", "monthly.save", payload, 0, request)).replayed).toBe(true);
  expect(await versions(month.id)).toEqual(before);
  await expect(db.query("UPDATE public.fr_monthly_versions SET snapshot='{}' WHERE monthly_id=$1", [month.id])).rejects.toMatchObject({ code: "P3002" });
  await expect(db.query("DELETE FROM public.fr_monthly_versions WHERE monthly_id=$1", [month.id])).rejects.toMatchObject({ code: "P3002" });
  expect(await versions(month.id)).toEqual(before);
});

test("failed monthly save leaves neither a rewritten source nor a misleading version snapshot", async () => {
  const { payload, month } = await monthlyFixture();
  const before = await versions(month.id);
  await expect(command(db, "admin", "monthly.save", {
    ...payload, parcelRevenueCents: "99999", extraRows: [{ ...payload.extraRows[0], rented: 4 }],
  }, month.revision)).rejects.toBeTruthy();
  expect(await versions(month.id)).toEqual(before);
  await db.exec(`
    CREATE FUNCTION fixture_reject_version_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic version audit failure'; END $$;
    CREATE TRIGGER fixture_reject_version_audit BEFORE INSERT ON public.fr_audit FOR EACH ROW
    EXECUTE FUNCTION fixture_reject_version_audit();
  `);
  await expect(command(db, "admin", "monthly.save", { ...payload, parcelRevenueCents: "20000" }, month.revision)).rejects.toBeTruthy();
  expect(await versions(month.id)).toEqual(before);
  expect((await snapshot(db)).months.find(row => row.id === month.id)).toEqual(month);
});
