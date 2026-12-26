import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  franchiseDatabase, franchiseDbRpc, franchiseIds, applicationPayload, applicationBody,
  queryAs, withFranchiseBackend,
} from "../fixtures/franchise-db";
import { POST, GET } from "../../app/api/fransize/application/route";
import { GET as readiness } from "../../app/api/fransize/readiness/route";
import { franchiseSource, withFranchiseSource } from "../../lib/franchise-attribution";

test("source URLs accept only market attribution and never retain arbitrary query data", () => {
  for (const input of [null, undefined, "https://outside.invalid", ["tirgus"], "admin", "TIRGUS", "tirgus&email=private"]) expect(franchiseSource(input)).toBeNull();
  expect(withFranchiseSource("/fransize/login", franchiseSource("tirgus"))).toBe("/fransize/login?no=tirgus");
  expect(withFranchiseSource("/fransize/login", null)).toBe("/fransize/login");
});

test("source is stored once atomically; receipts distinguish replay and reject changed attribution", async () => {
  const db = await franchiseDatabase();
  try {
    const key = randomUUID();
    const args = { p_user_id: franchiseIds.alice, p_email: "fixture@example.invalid",
      p_payload: { ...applicationPayload(), source: "tirgus" }, p_request_id: key, p_expected_revision: 0 };
    const first = await franchiseDbRpc(db, "marketplace_partner_submit", args);
    expect(first).toMatchObject({ submissionCreated: true, application: { source: "tirgus" } });
    expect(await franchiseDbRpc(db, "marketplace_partner_submit", args)).toMatchObject({ submissionCreated: false, application: { source: "tirgus" } });
    await expect(franchiseDbRpc(db, "marketplace_partner_submit", { ...args, p_payload: { ...args.p_payload, source: null } })).rejects.toMatchObject({ code: "P2002" });
    const rows = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM marketplace_partner_audit");
    expect(rows.rows[0].count).toBe(1);
    const legacy = { ...applicationPayload() };
    expect(await franchiseDbRpc(db, "marketplace_partner_submit", { ...args, p_payload: legacy })).toMatchObject({ submissionCreated: false, application: { source: "tirgus" } });
  } finally { await db.close(); }
});

test("legacy submit implementation stays inaccessible even to service_role", async () => {
  const db = await franchiseDatabase();
  try {
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      await expect(queryAs(db, role, "SELECT public.marketplace_partner_submit_v1($1::uuid,$2::text,$3::jsonb,$4::uuid,0)",
        [franchiseIds.alice,"fixture@example.invalid",JSON.stringify(applicationPayload()),randomUUID()])).rejects.toMatchObject({ code: "42501" });
    }
    for (const source of ["https://outside.invalid", {}, true, 0]) {
      await expect(franchiseDbRpc(db, "marketplace_partner_submit", {
        p_user_id: franchiseIds.alice, p_email: "fixture@example.invalid", p_payload: { ...applicationPayload(), source },
        p_request_id: randomUUID(), p_expected_revision: 0,
      })).rejects.toMatchObject({ code: "P2001" });
    }
  } finally { await db.close(); }
});

test("v1-only backend is not certified ready and does not accept v2 submissions", async () => {
  const db = await franchiseDatabase(false);
  try {
    await withFranchiseBackend(db, async () => {
      expect((await readiness()).status).toBe(503);
      expect((await GET(new Request("https://example.invalid", { headers: { authorization: "Bearer alice" } }))).status).toBe(503);
      const response = await POST(new Request("https://example.invalid", {
        method: "POST", headers: { authorization: "Bearer alice", "content-type": "application/json" },
        body: JSON.stringify(applicationBody(randomUUID(), { source: "tirgus" })),
      }));
      expect(response.status).toBe(503);
      expect((await db.query<{ count: number }>("SELECT count(*)::int AS count FROM marketplace_partner_applications")).rows[0].count).toBe(0);
    });
  } finally { await db.close(); }
});

test("honeypot and malformed source stop before partner RPCs without fake success", async () => {
  const db = await franchiseDatabase();
  try {
    await withFranchiseBackend(db, async calls => {
      for (const patch of [{ website: "https://bot.invalid" }, { website: true }, { source: "admin" }, { source: { role: "admin" } }]) {
        const response = await POST(new Request("https://example.invalid", {
          method: "POST", headers: { authorization: "Bearer alice", "content-type": "application/json" },
          body: JSON.stringify({ ...applicationBody(randomUUID()), ...patch }),
        }));
        expect(response.status).toBe(400);
      }
      expect(calls).toEqual([]);
    });
  } finally { await db.close(); }
});
