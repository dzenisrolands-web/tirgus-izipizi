import { test, expect } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { cabinetDatabase, queryAs } from "./harness";

let db: PGlite;
test.beforeEach(async () => { db = await cabinetDatabase({ broadStoragePolicy: true }); });
test.afterEach(async () => { await db?.close(); });

test("preexisting broad Storage policy cannot permit ordinary cabinet image writes", async () => {
  const name = `${randomUUID()}.webp`;
  const inserted = await queryAs<{ id: string }>(db, "admin",
    "INSERT INTO storage.objects(bucket_id,name) VALUES('fr-lockers',$1) RETURNING id", [name]);
  const id = inserted.rows[0].id;
  for (const identity of ["anon", "alice", "spoof", "unconfirmed"] as const) {
    await expect(queryAs(db, identity,
      "INSERT INTO storage.objects(bucket_id,name) VALUES('fr-lockers',$1)", [`${randomUUID()}.webp`])).rejects.toMatchObject({ code: "42501" });
    expect((await queryAs(db, identity,
      "UPDATE storage.objects SET name=$1 WHERE id=$2 RETURNING id", [`${randomUUID()}.webp`, id])).rows).toEqual([]);
    expect((await queryAs(db, identity, "DELETE FROM storage.objects WHERE id=$1 RETURNING id", [id])).rows).toEqual([]);
  }
  expect((await db.query<{ name: string }>("SELECT name FROM storage.objects WHERE id=$1", [id])).rows[0].name).toBe(name);
});

test("public image reads work; invalid filenames fail closed for administrators too", async () => {
  const name = `${randomUUID()}.webp`;
  await queryAs(db, "admin", "INSERT INTO storage.objects(bucket_id,name) VALUES('fr-lockers',$1)", [name]);
  expect((await queryAs<{ name: string }>(db, "anon", "SELECT name FROM storage.objects WHERE bucket_id='fr-lockers'")).rows).toEqual([{ name }]);
  for (const invalid of ["private.pdf", "../identity.webp", `${randomUUID()}.svg`, "contact@cabinet.invalid.webp"]) {
    await expect(queryAs(db, "admin", "INSERT INTO storage.objects(bucket_id,name) VALUES('fr-lockers',$1)", [invalid])).rejects.toMatchObject({ code: "42501" });
  }
  const bucket = (await db.query<{ public: boolean; limit: string; types: string[] }>(
    "SELECT public,file_size_limit::text \"limit\",allowed_mime_types types FROM storage.buckets WHERE id='fr-lockers'",
  )).rows[0];
  expect(bucket).toEqual({ public: true, limit: "2097152", types: ["image/webp"] });
});

test("restrictive guards preserve unrelated bucket behavior and prevent moving its object into cabinet", async () => {
  await db.exec("INSERT INTO storage.buckets(id,name) VALUES('fixture-existing','fixture-existing')");
  const inserted = await queryAs<{ id: string }>(db, "alice",
    "INSERT INTO storage.objects(bucket_id,name) VALUES('fixture-existing','synthetic.txt') RETURNING id");
  await expect(queryAs(db, "alice",
    "UPDATE storage.objects SET bucket_id='fr-lockers',name=$1 WHERE id=$2", [`${randomUUID()}.webp`, inserted.rows[0].id])).rejects.toMatchObject({ code: "42501" });
  expect((await queryAs(db, "alice",
    "DELETE FROM storage.objects WHERE id=$1 RETURNING id", [inserted.rows[0].id])).rows).toHaveLength(1);
});
