import { test, expect } from "@playwright/test";
import { cabinetDatabase, ids, queryAs } from "./harness";

test("offline harness applies native v1/v2 with Supabase-like inherited ACLs", async () => {
  const db = await cabinetDatabase({ baselineOnly: true });
  try {
    expect((await db.query<{ count: number }>("SELECT count(*)::int count FROM auth.users")).rows[0].count).toBe(5);
    const result = await queryAs<{ id: string; role: string }>(db, "alice", "SELECT auth.uid()::text id,current_user::text role");
    expect(result.rows[0]).toEqual({ id: ids.alice, role: "authenticated" });
    await db.exec("CREATE TABLE public.fixture_acl_probe(id integer)");
    const grants = await db.query<{ allowed: boolean }>("SELECT has_table_privilege('authenticated','fixture_acl_probe','UPDATE') allowed");
    expect(grants.rows[0].allowed).toBe(true);
    await expect(queryAs(db, "alice", "SELECT * FROM marketplace_partner_applications")).rejects.toMatchObject({ code: "42501" });
  } finally { await db.close(); }
});

test("role and JWT are transaction-local even after a failed statement", async () => {
  const db = await cabinetDatabase({ baselineOnly: true });
  try {
    await expect(queryAs(db, "alice", "SELECT 1/0")).rejects.toMatchObject({ code: "22012" });
    expect((await queryAs<{ id: string }>(db, "bob", "SELECT auth.uid()::text id")).rows[0].id).toBe(ids.bob);
    expect((await queryAs<{ id: string | null }>(db, "anon", "SELECT auth.uid()::text id")).rows[0].id).toBeNull();
    expect((await db.query<{ id: string | null }>("SELECT auth.uid()::text id")).rows[0].id).toBeNull();
  } finally { await db.close(); }
});
