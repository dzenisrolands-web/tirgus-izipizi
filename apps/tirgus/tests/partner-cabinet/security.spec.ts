import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import {
  approveProfile, cabinetDatabase, command, createLocker, createProfile, enableCabinet, ids, lockerPayload, profilePayload,
  queryAs, reason, rpc, snapshot,
} from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase(); });
test.afterEach(async () => { await db?.close(); });

test("only DB-confirmed identity may enter private RPCs; client claims cannot confirm email", async () => {
  for (const identity of ["anon", "unconfirmed", "service_role", "public"] as const) {
    await expect(snapshot(db, identity, "partner")).rejects.toBeTruthy();
    await expect(command(db, identity, "profile.save", profilePayload())).rejects.toBeTruthy();
  }
  await expect(queryAs(db, "unconfirmed", "SELECT fr_cabinet_snapshot('partner','{}')", [], {
    email_confirmed_at: "2020-01-01T00:00:00Z", email_verified: true,
  })).rejects.toBeTruthy();
  await enableCabinet(db);
  expect((await snapshot(db, "alice")).scope).toBe("partner");
});

test("admin authority comes from auth.users app metadata, not forged user/JWT metadata", async () => {
  expect((await snapshot(db)).permissions.canAdminister).toBe(true);
  for (const identity of ["alice", "spoof"] as const) {
    await expect(snapshot(db, identity, "admin")).rejects.toBeTruthy();
    await expect(command(db, identity, "settings.save", { enabled: true, reason })).rejects.toBeTruthy();
  }
  await expect(queryAs(db, "spoof", "SELECT fr_cabinet_snapshot('admin','{}')", [], {
    app_metadata: { is_super_admin: true }, user_metadata: { is_super_admin: true },
  })).rejects.toBeTruthy();
  await db.query("UPDATE auth.users SET raw_app_meta_data='{}' WHERE id=$1", [ids.admin]);
  await expect(snapshot(db)).rejects.toBeTruthy();
});

test("all cabinet raw tables and internal functions reject PUBLIC/anon/authenticated/service roles", async () => {
  const tables = (await db.query<{ name: string; rls: boolean }>(`
    SELECT c.relname name,c.relrowsecurity rls FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname LIKE 'fr\\_%' ESCAPE '\\'
  `)).rows;
  expect(tables.length).toBeGreaterThan(0);
  for (const table of tables) {
    expect(table.rls, table.name).toBe(true);
    for (const identity of ["public", "anon", "alice", "service_role"] as const) {
      await expect(queryAs(db, identity, `SELECT * FROM public."${table.name}"`)).rejects.toMatchObject({ code: "42501" });
    }
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
        const check = await db.query<{ allowed: boolean }>("SELECT has_table_privilege($1,$2,$3) allowed", [role, `public.${table.name}`, privilege]);
        expect(check.rows[0].allowed, `${role} ${table.name} ${privilege}`).toBe(false);
      }
    }
  }
  const publicFunctions = new Set(["fr_cabinet_ready", "fr_catalog", "fr_cabinet_snapshot", "fr_cabinet_command", "fr_cabinet_export"]);
  const functions = (await db.query<{ name: string; signature: string; proconfig: string[] | null; definer: boolean }>(`
    SELECT p.proname name,p.oid::regprocedure::text signature,p.proconfig,p.prosecdef definer
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'fr\\_%' ESCAPE '\\'
  `)).rows;
  expect(functions.length).toBeGreaterThan(0);
  for (const fn of functions) {
    if (fn.definer) expect(fn.proconfig?.some(value => value.startsWith("search_path=")), fn.name).toBe(true);
    if (publicFunctions.has(fn.name)) continue;
    if (fn.name === "fr_is_admin") {
      expect((await queryAs<{ value: boolean }>(db, "anon", "SELECT public.fr_is_admin() value")).rows[0].value).toBe(false);
      expect((await queryAs<{ value: boolean }>(db, "alice", "SELECT public.fr_is_admin() value")).rows[0].value).toBe(false);
      expect((await queryAs<{ value: boolean }>(db, "admin", "SELECT public.fr_is_admin() value")).rows[0].value).toBe(true);
    }
    for (const role of ["cabinet_public_probe", "anon", "authenticated", "service_role"]) {
      if (fn.name === "fr_is_admin" && ["anon", "authenticated"].includes(role)) continue;
      const result = await db.query<{ allowed: boolean }>("SELECT has_function_privilege($1,$2,'EXECUTE') allowed", [role, fn.signature]);
      expect(result.rows[0].allowed, `${role} ${fn.signature}`).toBe(false);
    }
  }
  const renamed = (await db.query<{ signature: string }>(`
    SELECT oid::regprocedure::text signature FROM pg_proc
    WHERE proname IN ('marketplace_partner_submit_v1','marketplace_partner_submit_v2','marketplace_partner_review_v2')
  `)).rows;
  expect(renamed).toHaveLength(3);
  for (const fn of renamed) {
    for (const role of ["cabinet_public_probe", "anon", "authenticated", "service_role"]) {
      const result = await db.query<{ allowed: boolean }>("SELECT has_function_privilege($1,$2,'EXECUTE') allowed", [role, fn.signature]);
      expect(result.rows[0].allowed, `${role} ${fn.signature}`).toBe(false);
    }
  }
});

test("profile ownership uses JWT and rejects supplied user IDs and unknown payload fields", async () => {
  await enableCabinet(db);
  const alice = await createProfile(db);
  const bob = await createProfile(db, "bob", { fullName: "Private Bob" });
  expect(alice.id).not.toBe(bob.id);
  const state = await snapshot(db, "alice");
  expect(state.profile?.id).toBe(alice.id);
  expect(JSON.stringify(state)).not.toContain("bob@cabinet.invalid");
  expect(JSON.stringify(state)).not.toContain("Private Bob");
  for (const injected of [{ userId: ids.bob }, { auth_user_id: ids.bob }, { id: bob.id }, { role: "admin" }]) {
    await expect(command(db, "alice", "profile.save", profilePayload(injected), alice.revision)).rejects.toBeTruthy();
  }
  expect((await snapshot(db, "bob")).profile?.fullName).toBe("Private Bob");
});

test("unclaimed offline partner keeps its financial UUID on confirmed email claim", async () => {
  await enableCabinet(db);
  await command(db, "admin", "partner.add", {
    email: "alice@cabinet.invalid", fullName: "Offline synthetic Alice", phone: "",
    partnerType: "person", companyName: "", companyRegNo: "", reason,
  });
  const offline = (await snapshot(db)).profiles.find(row => row.email === "alice@cabinet.invalid");
  expect(offline).toBeTruthy();
  await command(db, "alice", "profile.save", profilePayload(), 0);
  expect((await snapshot(db, "alice")).profile?.id).toBe(offline!.id);
  expect((await snapshot(db)).profiles.filter(row => row.email === "alice@cabinet.invalid")).toHaveLength(1);
});

test("catalog is closed before explicit activation and excludes private identity and plan fields", async () => {
  const locker = await createLocker(db, { planDailyParcels: 25, planOtherCents: "777" });
  const initial = await rpc(db, "anon", "fr_catalog");
  expect(initial).toEqual([]);
  expect(JSON.stringify(initial)).not.toContain("alice@cabinet.invalid");
  expect(JSON.stringify(initial)).not.toContain("iban");
  await enableCabinet(db);
  await createProfile(db);
  const catalog = JSON.stringify(await rpc(db, "anon", "fr_catalog"));
  expect(catalog).toContain(locker.id);
  for (const field of ["alice@cabinet.invalid", "iban", "planDailyParcels", "planOtherCents", "auth_user_id"]) expect(catalog).not.toContain(field);
});

test("unreconciled opening balance is never sold or reported as known free capacity", async () => {
  await enableCabinet(db);
  await createProfile(db);
  const locker = await createLocker(db, { openingBalanceVerified: false });
  expect(locker.availableBps).toBeNull();
  expect(JSON.stringify(await rpc(db, "anon", "fr_catalog"))).not.toContain(locker.id);
  await expect(command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 1 })).rejects.toBeTruthy();
});

for (const cancel of [false, true]) {
  test(`${cancel ? "cancelled" : "pending"} reservation references cannot reveal a subsequently unpublished quote or private stock`, async () => {
    await enableCabinet(db);
    await createProfile(db);
    const locker = await createLocker(db);
    await command(db, "alice", "reservation.create", { lockerId: locker.id, shareBps: 100 });
    const original = (await snapshot(db, "alice")).reservations[0];
    if (cancel) await command(db, "alice", "reservation.cancel", { id: original.id }, original.revision);
    await command(db, "admin", "locker.save", lockerPayload({
      id: locker.id, forSale: false, description: "PRIVATE UNPUBLISHED CONFIG", externalId: "private_physical_stock",
      pricePerPercentCents: "87654321", shareTotalBps: 9000, minShareBps: 500,
      palletPlaces: 999, palletPriceCents: "654321", compartments: 4321,
      maxDailyParcels: 1234, averageParcelCents: "6789", planDailyParcels: 777,
    }), locker.revision);
    const state = await snapshot(db, "alice");
    const reference = state.lockers.find(row => row.id === locker.id);
    expect(reference).toMatchObject({
      id: locker.id, name: locker.name, forSale: false, description: "", externalId: "",
      openingBalanceVerified: null, shareTotalBps: null, availableBps: null,
      pricePerPercentCents: null, minShareBps: null, palletPlaces: null, palletPriceCents: null, compartments: null,
    });
    expect(reference).not.toHaveProperty("maxMonthlyCents");
    const retained = state.reservations.find(row => row.id === original.id)!;
    expect(retained.pricePerPercentCents).toBe(original.pricePerPercentCents);
    expect(retained.netCents).toBe(original.netCents);
    expect(retained.grossCents).toBe(original.grossCents);
    for (const hidden of ["87654321", "654321", "PRIVATE UNPUBLISHED CONFIG", "private_physical_stock", "planDailyParcels"]) {
      expect(JSON.stringify(state)).not.toContain(hidden);
    }
    expect(JSON.stringify(await rpc(db, "anon", "fr_catalog"))).not.toContain(locker.id);
  });
}

test("expired owned shares do not disclose an otherwise computable current maximum scenario", async () => {
  await enableCabinet(db);
  await createProfile(db);
  const partner = await approveProfile(db);
  const locker = await createLocker(db, { maxDailyParcels: 50, averageParcelCents: "123", palletPlaces: 0, palletPriceCents: "0" });
  await command(db, "admin", "share.add", {
    partnerId: partner.id, lockerId: locker.id, shareBps: 100, investmentCents: "10000",
    startOn: "2024-01-01", endOn: "2024-12-31", contractNo: "SYNTHETIC-EXPIRED-OWNER", reason,
  });
  expect((await snapshot(db)).lockers.find(row => row.id === locker.id)?.maxMonthlyCents).toBe("186960");
  const own = await snapshot(db, "alice");
  expect(own.permissions.canReadFinancials).toBe(true);
  expect(own.shares).toHaveLength(1);
  expect(own.lockers.find(row => row.id === locker.id)).not.toHaveProperty("maxMonthlyCents");
});

test("locker configuration audit captures exact before/after cents and all historical extra definitions", async () => {
  await enableCabinet(db);
  const locker = await createLocker(db, { extras: [{ kind: "Synthetic audit extra", places: 3, priceCents: "101", active: true }] });
  const extra = (await snapshot(db)).extras.find(row => row.lockerId === locker.id)!;
  await command(db, "admin", "locker.save", lockerPayload({
    id: locker.id, pricePerPercentCents: "20003",
    extras: [{ id: extra.id, kind: extra.kind, places: 7, priceCents: "202", active: false }],
  }), locker.revision);
  const audit = (await snapshot(db)).audit.find(row => row.action === "locker.save"
    && (row.detail.after as { pricePerPercentCents?: string })?.pricePerPercentCents === "20003")!;
  expect(audit.detail.before).toMatchObject({ id: locker.id, pricePerPercentCents: "10001" });
  expect(audit.detail.after).toMatchObject({ id: locker.id, pricePerPercentCents: "20003" });
  expect(audit.detail.extrasBefore).toEqual([{ id: extra.id, kind: extra.kind, places: 3, priceCents: "101", active: true }]);
  expect(audit.detail.extrasAfter).toEqual([{ id: extra.id, kind: extra.kind, places: 7, priceCents: "202", active: false }]);
  function exactMoney(value: unknown, key = "") {
    if (key.endsWith("Cents") && value !== null) expect(typeof value).toBe("string");
    if (Array.isArray(value)) for (const item of value) exactMoney(item);
    else if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) exactMoney(item, name);
  }
  exactMoney(audit.detail);
});
