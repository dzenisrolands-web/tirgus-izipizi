import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  cabinetDatabase, command, createProfile, enableCabinet, reason, repositoryRoot, snapshot, syntheticIban,
} from "./harness";

test("actual read-only postflight preserves all ledger counts/audit/settings and emits no synthetic contacts or IBAN", async () => {
  const db = await cabinetDatabase();
  try {
    await enableCabinet(db);
    await createProfile(db, "alice", { iban: syntheticIban("321"), fullName: "Synthetic postflight private identity" });
    const settings = (await snapshot(db)).settings!;
    await command(db, "admin", "settings.save", { enabled: false, catalogEnabled: false, reason }, settings.revision);
    const before = await snapshot(db);
    const counts = async () => {
      const tables = (await db.query<{ name: string }>(
        "SELECT tablename name FROM pg_tables WHERE schemaname='public' AND starts_with(tablename,'fr_') ORDER BY tablename",
      )).rows;
      const result: Record<string, number> = {};
      for (const { name } of tables) result[name] = (await db.query<{ count: number }>(`SELECT count(*)::int count FROM public."${name}"`)).rows[0].count;
      return result;
    };
    const beforeCounts = await counts();
    const path = process.env.CABINET_TEST_POSTFLIGHT ?? resolve(repositoryRoot, "supabase/deployments/partner-cabinet/postflight.sql");
    const results = await db.exec(readFileSync(path, "utf8"));
    const rows = results.flatMap(result => result.rows) as Record<string, unknown>[];
    expect(rows.some(row => row.transaction_read_only === "on")).toBe(true);
    const acl = rows.filter(row => "rls_enabled" in row);
    expect(acl.length).toBeGreaterThan(0);
    expect(acl.every(row => row.rls_enabled === true && row.anon_raw_access === false
      && row.authenticated_raw_access === false && row.service_raw_access === false)).toBe(true);
    const text = JSON.stringify(rows);
    for (const value of ["Synthetic postflight private identity", "alice@cabinet.invalid", syntheticIban("321")]) expect(text).not.toContain(value);
    expect(await counts()).toEqual(beforeCounts);
    expect(await snapshot(db)).toEqual(before);
    expect((await db.query<{ readonly: string }>("SELECT current_setting('transaction_read_only') readonly")).rows[0].readonly).toBe("off");
  } finally { await db.close(); }
});
