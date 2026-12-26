import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { franchiseDatabase, franchiseDbRpc, applicationPayload, franchiseIds, queryAs, migrationSql } from "../fixtures/franchise-db";
import type { FranchiseState } from "../../lib/franchise-contract";

let db: PGlite;
test.beforeEach(async () => { db = await franchiseDatabase(); });
test.afterEach(async () => { await db?.close(); });
const submit = (user = franchiseIds.alice, request = randomUUID(), expected = 0, payload = applicationPayload()) =>
  franchiseDbRpc(db, "marketplace_partner_submit", {
    p_user_id: user, p_email: "partner@example.invalid", p_payload: payload, p_request_id: request, p_expected_revision: expected,
  }).then(value => {
    const { application, membership } = value as FranchiseState;
    return { application, membership };
  });
const review = (state: FranchiseState, action = "approve", request = randomUUID(), reason = "Checked by fixture operator") =>
  franchiseDbRpc(db, "marketplace_partner_review", {
    p_actor_id: franchiseIds.admin, p_application_id: state.application!.id, p_action: action,
    p_expected_revision: state.application!.revision, p_reason: reason, p_request_id: request,
  }) as Promise<FranchiseState>;
async function auditCount() { return (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM marketplace_partner_audit")).rows[0].count; }

test("migration revokes inherited raw ACLs, enables RLS and grants only narrow service RPCs", async () => {
  expect(await franchiseDbRpc(db, "marketplace_partner_ready")).toEqual({ ready: true, version: "franchise-entry-v2" });
  for (const role of ["anon","authenticated","service_role"] as const) {
    for (const table of ["applications","memberships","audit"]) {
      for (const privilege of ["SELECT","INSERT","UPDATE","DELETE"]) {
        const result = await db.query<{ allowed: boolean }>("SELECT has_table_privilege($1,$2,$3) AS allowed",
          [role,`public.marketplace_partner_${table}`,privilege]);
        expect(result.rows[0].allowed, `${role} ${table} ${privilege}`).toBe(false);
      }
      await expect(queryAs(db, role, `SELECT * FROM public.marketplace_partner_${table}`)).rejects.toMatchObject({ code: "42501" });
    }
  }
  for (const role of ["anon","authenticated"] as const) {
    await expect(queryAs(db, role, "SELECT public.marketplace_partner_state($1::uuid)", [franchiseIds.alice])).rejects.toMatchObject({ code: "42501" });
    await expect(queryAs(db, role, "SELECT public.marketplace_partner_ready()")).rejects.toMatchObject({ code: "42501" });
  }
  const rows = await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE relname IN ('marketplace_partner_applications','marketplace_partner_memberships','marketplace_partner_audit')");
  expect(rows.rows).toHaveLength(3);
  expect(rows.rows.every(row => row.relrowsecurity)).toBe(true);
});

test("submission is one pending application, no automatic membership; other users see nothing", async () => {
  const state = await submit();
  expect(state.application).toMatchObject({ status: "pending", revision: 1, contactName: "Fixture partner" });
  expect(state.membership).toBeNull();
  expect(await franchiseDbRpc(db, "marketplace_partner_state", { p_user_id: franchiseIds.bob })).toEqual({ application: null, membership: null });
  expect(await auditCount()).toBe(1);
  const audit = (await db.query<{ text: string }>("SELECT row_to_json(a)::text AS text FROM marketplace_partner_audit a")).rows[0].text;
  expect(audit).not.toContain("partner@example.invalid");
  expect(audit).not.toContain("+37120000000");
});

test("idempotent retries do not insert/audit twice and cannot reuse a key for another user/payload", async () => {
  const key = randomUUID();
  const state = await submit(franchiseIds.alice, key);
  expect(await submit(franchiseIds.alice, key)).toEqual(state);
  await expect(submit(franchiseIds.bob, key)).rejects.toMatchObject({ code: "P2002" });
  await expect(submit(franchiseIds.alice, key, 0, { ...applicationPayload(), city: "Changed" })).rejects.toMatchObject({ code: "P2002" });
  await expect(submit()).rejects.toMatchObject({ code: "P2002" });
  expect(await auditCount()).toBe(1);
});

test("SELECT-only postflight detects ACL drift instead of certifying an unsafe install", async () => {
  const sql = readFileSync(resolve(__dirname, "../../../../supabase/deployments/franchise-entry/verify.sql"), "utf8");
  const checked = await db.query<{ verification: { ready: boolean; issues: string[] } }>(sql);
  expect(checked.rows[0].verification).toMatchObject({ ready: true, issues: [] });
  await db.exec("GRANT SELECT ON marketplace_partner_applications TO anon");
  const broken = await db.query<{ verification: { ready: boolean; issues: string[] } }>(sql);
  expect(broken.rows[0].verification.ready).toBe(false);
  expect(broken.rows[0].verification.issues.some(issue => issue.includes("Unexpected raw grant"))).toBe(true);
});

test("approval, suspension and resume update membership and audit atomically with revisions", async () => {
  const submissionKey = randomUUID();
  let state = await submit(franchiseIds.alice, submissionKey);
  const key = randomUUID(), original = state;
  state = await review(state, "approve", key);
  expect(state.application).toMatchObject({ status: "approved", revision: 2 });
  expect(state.membership?.status).toBe("active");
  expect(await submit(franchiseIds.alice, submissionKey)).toEqual(state);
  expect(await review(original, "approve", key)).toEqual(state);
  await expect(review(original, "reject")).rejects.toMatchObject({ code: "P2002" });
  state = await review(state, "suspend");
  expect(state.application?.revision).toBe(3);
  expect(state.membership?.status).toBe("suspended");
  expect(await submit(franchiseIds.alice, submissionKey)).toEqual(state);
  await expect(submit(franchiseIds.alice, randomUUID(), 3)).rejects.toMatchObject({ code: "P2002" });
  state = await review(state, "resume");
  expect(state.membership?.status).toBe("active");
  expect(await auditCount()).toBe(4);
  const audits = await db.query<{ text: string }>("SELECT after_value::text AS text FROM marketplace_partner_audit");
  expect(audits.rows.every(row => !row.text.includes("Fixture partner") && !row.text.includes("phone"))).toBe(true);
});

test("rejection can be resubmitted only with current revision and cooldown, never duplicates", async () => {
  const rejected = await review(await submit(), "reject");
  expect(rejected.application).toMatchObject({ status: "rejected", revision: 2 });
  await expect(submit(franchiseIds.alice, randomUUID(), 1)).rejects.toMatchObject({ code: "P2002" });
  await expect(submit(franchiseIds.alice, randomUUID(), 2)).rejects.toMatchObject({ code: "P2003" });
  await db.exec("UPDATE marketplace_partner_applications SET submitted_at=now()-interval '61 seconds'");
  const state = await submit(franchiseIds.alice, randomUUID(), 2);
  expect(state.application).toMatchObject({ id: rejected.application!.id, status: "pending", revision: 3, decisionReason: null });
  expect(state.membership).toBeNull();
  expect(await auditCount()).toBe(3);
});

test("failed audit write rolls back approval and membership", async () => {
  const original = await submit();
  await db.exec(`CREATE FUNCTION fixture_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic audit failure'; END $$;
    CREATE TRIGGER fixture_reject_audit BEFORE INSERT ON marketplace_partner_audit FOR EACH ROW
      WHEN (NEW.action='approve') EXECUTE FUNCTION fixture_reject_audit();`);
  await expect(review(original)).rejects.toBeTruthy();
  expect(await franchiseDbRpc(db, "marketplace_partner_state", { p_user_id: franchiseIds.alice })).toEqual(original);
  expect(await auditCount()).toBe(1);
});

test("audit is immutable even for owner; account deletion leaves audit without blocking deletion", async () => {
  await review(await submit());
  await expect(db.exec("UPDATE marketplace_partner_audit SET action='reject'")).rejects.toThrow("append-only");
  await expect(db.exec("DELETE FROM marketplace_partner_audit")).rejects.toThrow("append-only");
  await db.query("DELETE FROM auth.users WHERE id=$1", [franchiseIds.alice]);
  expect(await franchiseDbRpc(db, "marketplace_partner_state", { p_user_id: franchiseIds.alice })).toEqual({ application: null, membership: null });
  expect(await auditCount()).toBe(2);
});

test("raw service RPC validation rejects untrusted fields, invalid consent and malformed text", async () => {
  for (const payload of [
    { ...applicationPayload(), role: "admin" }, { ...applicationPayload(), consentVersion: "false" },
    { ...applicationPayload(), city: "" }, { ...applicationPayload(), contactName: "line\nbreak" },
    { ...applicationPayload(), interest: "invented" }, { ...applicationPayload(), message: "a".repeat(2001) },
  ]) await expect(submit(franchiseIds.alice, randomUUID(), 0, payload)).rejects.toMatchObject({ code: "P2001" });
  expect(await auditCount()).toBe(0);
});

test("migration fails atomically on duplicate installation rather than assuming schema compatibility", async () => {
  await submit();
  await expect(db.exec(migrationSql())).rejects.toMatchObject({ code: "42P07" });
  await db.exec("ROLLBACK");
  expect(await auditCount()).toBe(1);
});
