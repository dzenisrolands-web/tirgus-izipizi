import { test, expect, type Page, type Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import {
  cabinetDatabase, command, createLocker, createProfile, enableCabinet, lockerPayload, profilePayload, snapshot, syntheticIban,
} from "./harness";
import { createCabinetHttpAdapter, fixtureToken, type UserIdentity } from "./http-adapter";

let db: PGlite;
let adapter: ReturnType<typeof createCabinetHttpAdapter>;
test.beforeEach(async () => {
  db = await cabinetDatabase();
  await enableCabinet(db);
  adapter = createCabinetHttpAdapter(db);
});
test.afterEach(async () => { await adapter?.restore(); await db?.close(); });
function request(path = "", identity?: UserIdentity, init: RequestInit = {}) {
  return new Request(`http://localhost:3210/api/${path.startsWith("admin/") ? path : `fransize/cabinet${path}`}`, {
    ...init,
    headers: {
      ...(identity ? { authorization: `Bearer ${fixtureToken(identity)}` } : {}),
      ...Object.fromEntries(new Headers(init.headers).entries()),
    },
  });
}
function privateHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toContain("private");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-robots-tag")).toContain("noindex");
  expect(response.headers.get("vary")).toContain("Authorization");
}
const postProfile = (requestId = randomUUID(), patch: Record<string, unknown> = {}) => ({
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "profile.save", expectedRevision: 0, requestId, payload: profilePayload(patch) }),
});

test("actual handler+SDK require confirmed DB identities and trusted admin app metadata with private responses", async () => {
  const missing = await adapter.dispatch(request());
  expect(missing.status).toBe(401);
  privateHeaders(missing);
  expect((await missing.json()).code).toBe("UNAUTHORIZED");
  const unconfirmed = await adapter.dispatch(request("", "unconfirmed"));
  expect(unconfirmed.status).toBe(403);
  expect((await unconfirmed.json()).code).toBe("EMAIL_UNVERIFIED");
  const spoof = await adapter.dispatch(request("admin/fransize/cabinet", "spoof"));
  expect(spoof.status).toBe(403);
  const admin = await adapter.dispatch(request("admin/fransize/cabinet", "admin"));
  expect(admin.status).toBe(200);
  expect((await admin.json()).snapshot.permissions.canAdminister).toBe(true);
  privateHeaders(admin);
  expect(adapter.calls.filter(call => call.kind === "denied")).toEqual([]);
});

test("actual API command persists one profile with real SQL ownership and retry receipt", async () => {
  const key = randomUUID(), init = postProfile(key);
  const first = await adapter.dispatch(request("", "alice", init));
  expect(first.status).toBe(200);
  privateHeaders(first);
  const created = await first.json();
  expect(created.receipt).toMatchObject({ action: "profile.save", replayed: false });
  expect(created.snapshot.profile.id).toBe((await snapshot(db, "alice")).profile?.id);
  const replay = await adapter.dispatch(request("", "alice", init));
  expect(replay.status).toBe(200);
  expect((await replay.json()).receipt.replayed).toBe(true);
  const changed = await adapter.dispatch(request("", "alice", postProfile(key, { city: "Changed City" })));
  expect(changed.status).toBe(409);
  const bob = await adapter.dispatch(request("", "bob"));
  expect(bob.status).toBe(200);
  expect((await bob.json()).snapshot.profile).toBeNull();
  expect((await snapshot(db)).profiles).toHaveLength(1);
  const commandCall = adapter.calls.find(call => call.kind === "rpc" && call.path === "fr_cabinet_command");
  expect(commandCall?.identity).toBe("alice");
  expect(commandCall?.body).not.toHaveProperty("p_user_id");
});

test("actual request validation rejects foreign authority fields, malformed JSON and oversized payload without mutations", async () => {
  for (const response of [
    await adapter.dispatch(request("", "alice", postProfile(randomUUID(), { userId: "forged" }))),
    await adapter.dispatch(request("", "alice", { method: "POST", headers: { "content-type": "application/json" }, body: "{" })),
  ]) {
    expect(response.status).toBe(400);
    privateHeaders(response);
  }
  expect((await adapter.dispatch(request("", "alice", {
    method: "POST", headers: { "content-type": "text/plain" }, body: "{}",
  }))).status).toBe(415);
  expect((await adapter.dispatch(request("", "alice", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ padding: "x".repeat(40000) }),
  }))).status).toBe(413);
  expect((await snapshot(db)).profiles).toEqual([]);
});

test("actual partner snapshot accepts empty or physical-code external locker IDs without leaking admin plans", async () => {
  let locker = await createLocker(db, { externalId: "", planDailyParcels: 25, planOtherCents: "777" });
  for (const externalId of ["", "business_garden"]) {
    if (externalId) {
      await command(db, "admin", "locker.save", lockerPayload({
        id: locker.id, externalId, planDailyParcels: 25, planOtherCents: "777",
      }), locker.revision);
      locker = (await snapshot(db)).lockers.find(row => row.id === locker.id)!;
    }
    const response = await adapter.dispatch(request("?view=profile", "alice"));
    expect(response.status).toBe(200);
    privateHeaders(response);
    const body = await response.json();
    const projected = body.snapshot.lockers.find((row: { id: string }) => row.id === locker.id);
    expect(projected.externalId).toBe(externalId);
    expect(projected).not.toHaveProperty("planDailyParcels");
    expect(projected).not.toHaveProperty("planOtherCents");
    expect(body.snapshot.profile).toBeNull();
  }
});

test("actual export handler produces private injection-safe CSV and rejects partner-wide contacts", async () => {
  await createProfile(db, "alice", { fullName: "=1+1" });
  const admin = await adapter.dispatch(request("admin/fransize/cabinet/export?report=partners", "admin"));
  expect(admin.status).toBe(200);
  expect(admin.headers.get("content-type")).toContain("text/csv");
  expect(admin.headers.get("content-disposition")).toContain("attachment");
  privateHeaders(admin);
  expect(await admin.text()).toContain("\"'=1+1\"");
  const partner = await adapter.dispatch(request("/export?report=partners", "alice"));
  expect(partner.status).toBe(403);
  privateHeaders(partner);
});

test("actual catalog snapshot after UI-equivalent profile save contains the published reservable locker", async () => {
  const locker = await createLocker(db, {
    name: "Sintētisks UI pakomāts", externalId: "", pricePerPercentCents: "10000",
    shareTotalBps: 1000, minShareBps: 100, palletPlaces: 0, palletPriceCents: "0", extras: [],
  });
  const saved = await adapter.dispatch(request("?view=profile", "alice", postProfile(randomUUID(), {
    fullName: "=SYNTHETIC-UI-PARTNER", city: "Sintētiska pilsēta",
    address: "Sintētiska adrese 1", iban: syntheticIban("123456"),
  })));
  expect(saved.status).toBe(200);
  expect((await saved.json()).snapshot.profile.status).toBe("pending");
  const response = await adapter.dispatch(request("?view=catalog", "alice"));
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(body.snapshot.permissions.canReserve).toBe(true);
  expect(body.snapshot.settings).toMatchObject({ enabled: true, catalogEnabled: true });
  expect(body.snapshot.lockers.find((row: { id: string }) => row.id === locker.id)).toMatchObject({
    id: locker.id, name: "Sintētisks UI pakomāts", active: true, forSale: true,
    openingBalanceVerified: true, availableBps: 1000, minShareBps: 100, status: "operating",
  });
});

test("actual readiness and catalog handlers stay unavailable when operator activation flag is off", async () => {
  const ready = await adapter.dispatch(request("/readiness"));
  expect(ready.status).toBe(200);
  expect((await ready.json()).ready).toBe(true);
  const catalog = await adapter.dispatch(request("/catalog"));
  expect(catalog.status).toBe(200);
  expect((await catalog.json()).catalog).toEqual([]);
  process.env.PARTNER_CABINET_ENABLED = "false";
  const disabled = await adapter.dispatch(request("/readiness"));
  expect(disabled.status).toBe(503);
  expect((await disabled.json()).ready).toBe(false);
  privateHeaders(disabled);
});

test("adapter denies unmapped network/raw-table access and queues simultaneous independent-user SQL requests", async () => {
  await expect(adapter.backendFetch("https://external.invalid/rest/v1/rpc/fr_cabinet_snapshot")).rejects.toThrow("external");
  await expect(adapter.backendFetch("https://example.invalid/rest/v1/fr_partners")).rejects.toThrow("mapped RPC");
  await expect(adapter.backendFetch("https://example.invalid/auth/v1/signup", { method: "POST", body: "{}" })).rejects.toThrow("mapped RPC");
  const responses = await Promise.all([
    adapter.dispatch(request("", "alice")), adapter.dispatch(request("", "bob")),
    adapter.dispatch(request("admin/fransize/cabinet", "admin")),
  ]);
  expect(responses.map(response => response.status)).toEqual([200, 200, 200]);
  const values = await Promise.all(responses.map(response => response.json()));
  expect(values[0].snapshot.permissions.canAdminister).toBe(false);
  expect(values[1].snapshot.permissions.canAdminister).toBe(false);
  expect(values[2].snapshot.permissions.canAdminister).toBe(true);
  expect(adapter.calls.filter(call => call.kind === "denied")).toHaveLength(3);
});

test("browser adapter preserves complete Authorization headers even when abbreviated headers omit them", async () => {
  await createProfile(db);
  let routeHandler: ((route: Route) => Promise<void>) | undefined;
  let fulfilled: { status?: number; body?: string | Buffer } | undefined;
  const page = {
    addInitScript: async () => undefined,
    route: async (_pattern: string, handler: (route: Route) => Promise<void>) => { routeHandler = handler; },
    unroute: async () => undefined,
  } as unknown as Page;
  await adapter.installPage(page, { appOrigin: "http://localhost:3210", identity: "alice" });
  const route = {
    request: () => ({
      url: () => "http://localhost:3210/api/fransize/cabinet?view=catalog",
      method: () => "GET", postData: () => null,
      headers: () => ({}),
      allHeaders: async () => ({ authorization: `Bearer ${fixtureToken("alice")}` }),
    }),
    fulfill: async (value: { status?: number; body?: string | Buffer }) => { fulfilled = value; },
    abort: async () => { throw new Error("Unexpected blocked synthetic route"); },
    continue: async () => { throw new Error("Unexpected real network continuation"); },
  } as unknown as Route;
  await routeHandler!(route);
  expect(fulfilled?.status).toBe(200);
  const value = JSON.parse(Buffer.from(fulfilled!.body!).toString("utf8"));
  expect(value.snapshot.profile.email).toBe("alice@cabinet.invalid");
  expect(adapter.calls.find(call => call.kind === "transport")).toMatchObject({
    identity: "alice", authHeaderPresent: true, fixtureIdentityMatched: true,
  });
});

test("direct actual handler treats HEAD as read-only and refuses command bodies on unsupported methods", async () => {
  const root = process.env.CABINET_TEST_LIB_ROOT ?? resolve(__dirname, "../../lib/partner-cabinet");
  const { handleCabinet } = createRequire(__filename)(resolve(root, "server.ts")) as {
    handleCabinet(request: Request, scope: "partner"): Promise<Response>;
  };
  const before = await snapshot(db);
  const head = await handleCabinet(request("", "alice", { method: "HEAD" }), "partner");
  expect(head.status).toBe(200);
  privateHeaders(head);
  expect((await head.json()).snapshot.profile).toBeNull();
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    const response = await handleCabinet(request("", "alice", { ...postProfile(), method }), "partner");
    expect(response.status).toBe(405);
    privateHeaders(response);
    expect((await response.json()).code).toBe("METHOD_NOT_ALLOWED");
  }
  expect(await snapshot(db)).toEqual(before);
  expect(adapter.calls.some(call => call.kind === "rpc" && call.path === "fr_cabinet_command")).toBe(false);
});
