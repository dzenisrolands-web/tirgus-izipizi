import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { GET as ready } from "../../app/api/fransize/readiness/route";
import { GET as state, POST as submit } from "../../app/api/fransize/application/route";
import { GET as list, POST as decide } from "../../app/api/admin/fransize/route";
import { franchiseDatabase, withFranchiseBackend, applicationBody, franchiseIds } from "../fixtures/franchise-db";
import { franchiseApplication, franchiseState } from "../../lib/franchise-server";

let db: PGlite;
test.beforeEach(async () => { db = await franchiseDatabase(); });
test.afterEach(async () => { await db?.close(); });
const request = (body?: unknown, token: string | null = "alice", query = "") => new Request(`https://example.invalid/api/test${query}`, {
  method: body === undefined ? "GET" : "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test("operator pause prevents readiness and submissions without removing stored records", async () => {
  const original = process.env.FRANCHISE_ENTRY_ENABLED;
  try {
    process.env.FRANCHISE_ENTRY_ENABLED = "false";
    await withFranchiseBackend(db, async calls => {
      expect((await ready()).status).toBe(503);
      expect((await submit(request(applicationBody(randomUUID())))).status).toBe(503);
      expect(calls).toEqual([]);
      expect(await count()).toBe(0);
    });
  } finally {
    if (original === undefined) delete process.env.FRANCHISE_ENTRY_ENABLED;
    else process.env.FRANCHISE_ENTRY_ENABLED = original;
  }
});
const json = async (response: Response) => {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toBe("Authorization, Cookie");
  return response.json();
};
const count = async () => (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM marketplace_partner_applications")).rows[0].count;

test("readiness checks only the versioned backend and fails closed if not installed", async () => {
  await withFranchiseBackend(db, async calls => {
    const response = await ready();
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ ready: true, version: "franchise-entry-v2" });
    expect(calls.map(call => call.path)).toEqual(["marketplace_partner_ready"]);
  });
  await withFranchiseBackend(db, async () => {
    const response = await ready();
    expect(response.status).toBe(503);
    expect(await json(response)).toEqual({ ready: false, version: "franchise-entry-v2" });
  }, { unavailable: true });
});

for (const token of [null, "invalid"]) {
  test(`anonymous/invalid token ${token} cannot read, submit or administer`, async () => {
    await withFranchiseBackend(db, async calls => {
      for (const response of [
        await state(request(undefined, token)), await submit(request(applicationBody(randomUUID()), token)),
        await list(request(undefined, token)), await decide(request({}, token)),
      ]) {
        expect(response.status).toBe(401);
        expect((await json(response)).ok).toBe(false);
      }
      expect(calls).toEqual([]);
    });
  });
}

test("verified email is required before any partner DB access", async () => {
  await withFranchiseBackend(db, async calls => {
    expect((await state(request(undefined, "unverified"))).status).toBe(403);
    const response = await submit(request(applicationBody(randomUUID()), "unverified"));
    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("EMAIL_UNVERIFIED");
    expect(calls).toEqual([]);
  });
});

test("existing buyer/seller identity submits once and every query is bound to verified author", async () => {
  await withFranchiseBackend(db, async calls => {
    const body = applicationBody(randomUUID());
    const first = await submit(request(body));
    expect(first.status).toBe(200);
    const saved = await json(first);
    expect(saved.state.application).toMatchObject({ status: "pending", revision: 1 });
    expect(saved.state.membership).toBeNull();
    const replay = await json(await submit(request(body)));
    expect(replay.state).toEqual(saved.state);
    expect(saved.submissionCreated).toBe(true);
    expect(replay.submissionCreated).toBe(false);
    const other = await json(await state(request(undefined, "bob", `?user_id=${franchiseIds.alice}`)));
    expect(other.state).toEqual({ application: null, membership: null });
    const submissions = calls.filter(call => call.path === "marketplace_partner_submit");
    expect(submissions.every(call => call.body.p_user_id === franchiseIds.alice && call.body.p_email === "alice@example.invalid")).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("last_submit_payload");
    expect(JSON.stringify(saved)).not.toContain("alice@example.invalid");
    expect(await count()).toBe(1);
  });
});

for (const patch of [
  { consent: false }, { interest: "admin" }, { contactName: "" }, { phone: "letters" },
  { phone: "((((((" }, { city: "a".repeat(121) }, { company: "a".repeat(201) },
  { message: "a".repeat(2001) }, { city: "line\nbreak" }, { requestId: "not-uuid" },
  { expectedRevision: -1 }, { expectedRevision: 1.5 }, { user_id: franchiseIds.bob }, { status: "approved" }, { email: "forged@example.invalid" },
]) {
  test(`invalid/untrusted submission fields ${JSON.stringify(patch).slice(0,90)}`, async () => {
    await withFranchiseBackend(db, async calls => {
      const response = await submit(request({ ...applicationBody(randomUUID()), ...patch }));
      expect(response.status).toBe(400);
      expect(calls).toEqual([]);
      expect(await count()).toBe(0);
    });
  });
}

test("malformed JSON, scalar payload, unsupported content and oversized streams never reach RPCs", async () => {
  await withFranchiseBackend(db, async calls => {
    for (const raw of ["null", "[]", "{"]) {
      expect((await submit(new Request("https://example.invalid/test", {
        method: "POST", headers: { authorization: "Bearer alice", "content-type": "application/json" }, body: raw,
      }))).status).toBe(400);
    }
    expect((await submit(new Request("https://example.invalid/test", {
      method: "POST", headers: { authorization: "Bearer alice", "content-type": "text/plain" }, body: "{}",
    }))).status).toBe(415);
    expect((await submit(request(applicationBody(randomUUID(), { message: "a".repeat(17000) })))) .status).toBe(413);
    expect(calls).toEqual([]);
  });
});

test("schema outage or malformed projection is 503 without fake success", async () => {
  await withFranchiseBackend(db, async () => {
    expect((await state(request())).status).toBe(503);
    expect((await submit(request(applicationBody(randomUUID())))).status).toBe(503);
    expect(await count()).toBe(0);
  }, { unavailable: true });
  await withFranchiseBackend(db, async () => {
    const response = await state(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("not-a-state");
  }, { badProjection: true });
});

test("only trusted superadmin metadata can list or review", async () => {
  await withFranchiseBackend(db, async calls => {
    for (const token of ["alice", "bob", "fake-admin"]) {
      expect((await list(request(undefined, token))).status).toBe(403);
      expect((await decide(request({}, token))).status).toBe(403);
    }
    expect(calls).toEqual([]);
  });
});

test("admin review uses verified actor, requires revision/reason and grants no global role", async () => {
  await withFranchiseBackend(db, async calls => {
    const original = (await json(await submit(request(applicationBody(randomUUID()))))).state.application;
    const body = { applicationId: original.id, action: "approve", expectedRevision: 1, requestId: randomUUID(), reason: "Contract checked" };
    expect((await decide(request({ ...body, reason: "" }, "admin"))).status).toBe(400);
    const decision = await decide(request(body, "admin"));
    expect(decision.status).toBe(200);
    const approved = await json(decision);
    expect(approved.state.membership.status).toBe("active");
    expect(approved.state.application.revision).toBe(2);
    expect(await json(await decide(request(body, "admin")))).toEqual(approved);
    expect((await decide(request({ ...body, requestId: randomUUID() }, "admin"))).status).toBe(409);
    const queued = await json(await list(request(undefined, "admin")));
    expect(queued.items).toHaveLength(1);
    expect(queued.items[0].email).toBe("alice@example.invalid");
    expect(calls.filter(call => call.path === "marketplace_partner_review").every(call => call.body.p_actor_id === franchiseIds.admin)).toBe(true);
    const stateResponse = await json(await state(request()));
    expect(stateResponse.state.membership.status).toBe("active");
    expect(JSON.stringify(stateResponse)).not.toContain("is_super_admin");
  });
});

test("admin queue is bounded and keyset cursor returns the remaining rows", async () => {
  await db.exec(`
    INSERT INTO auth.users SELECT ('90000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid FROM generate_series(1,51) i;
    INSERT INTO marketplace_partner_applications(user_id,email,contact_name,phone,city,interest,consent_version,last_request_id,last_submit_payload)
    SELECT id,'fixture@example.invalid','Fixture','20000000','Fixture','community','franchise-contact-v1',gen_random_uuid(),'{}'
    FROM auth.users WHERE id::text LIKE '90000000-%';`);
  await withFranchiseBackend(db, async () => {
    const first = await json(await list(request(undefined, "admin")));
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).toEqual(expect.any(String));
    const next = await json(await list(request(undefined, "admin", `?cursor=${first.nextCursor}`)));
    expect(next.items).toHaveLength(1);
    expect(next.nextCursor).toBeNull();
    expect(first.items.some((row: { id: string }) => row.id === next.items[0].id)).toBe(false);
    expect((await list(request(undefined, "admin", "?cursor=malformed!"))).status).toBe(400);
  });
});

test("HTTP projections whitelist fields and reject inconsistent approval/member state", () => {
  const value = {
    id: randomUUID(), contactName: "Fixture", phone: "20000000", city: "City", company: "", message: "",
    consentVersion: "franchise-contact-v1", interest: "new-point", status: "pending", revision: 1,
    submittedAt: "2020-01-01T00:00:00Z", updatedAt: "2020-01-01T00:00:00Z", decisionReason: null,
    secretNote: "must-not-leak", user_id: franchiseIds.bob, email: "private@example.invalid", source: null,
  };
  expect(franchiseApplication(value)).not.toHaveProperty("secretNote");
  expect(franchiseApplication(value)).not.toHaveProperty("email");
  expect(() => franchiseState({ application: { ...value, status: "approved" }, membership: null })).toThrow();
  expect(() => franchiseState({ application: value, membership: { status: "active", updatedAt: value.updatedAt } })).toThrow();
});
