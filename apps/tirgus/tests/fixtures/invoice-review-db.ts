import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

export const reviewIds = {
  seller: "20000000-0000-4000-8000-000000000001",
  other: "20000000-0000-4000-8000-000000000002",
  order: "30000000-0000-4000-8000-000000000001",
  listing: "40000000-0000-4000-8000-000000000001",
  actor: "10000000-0000-4000-8000-000000000001",
};
export async function reviewDatabase() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE sellers(id uuid PRIMARY KEY,user_id uuid,name text,legal_name text,registration_number text,
      vat_number text,legal_address text,bank_name text,bank_iban text,self_billing_agreed boolean,
      self_billing_agreement_version text,delivery_mode text);
    CREATE TABLE listings(id uuid PRIMARY KEY,vat_rate integer);
    CREATE TABLE orders(id uuid PRIMARY KEY,order_number text,paid_at timestamptz,items jsonb,payment_status text,
      total_cents integer,total_amount numeric,delivery_fee numeric,promo_discount_cents integer);
    CREATE TABLE invoices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),invoice_number text UNIQUE NOT NULL,
      seller_id uuid REFERENCES sellers(id),period_start date NOT NULL,period_end date NOT NULL,
      total_gross_cents integer NOT NULL,total_ex_vat_cents integer,total_product_vat_cents integer,
      total_commission_cents integer NOT NULL,commission_vat_rate integer,commission_vat_cents integer,
      courier_fee_cents integer,courier_order_count integer,total_net_cents integer NOT NULL,
      seller_legal_name text,seller_reg_number text,seller_vat_number text,seller_legal_address text,
      seller_bank_name text,seller_bank_iban text,status text NOT NULL CHECK(status IN('draft','sent','paid','disputed','cancelled')),
      UNIQUE(seller_id,period_start,period_end));
    CREATE TABLE invoice_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),invoice_id uuid NOT NULL REFERENCES invoices(id),
      order_id uuid REFERENCES orders(id),order_number text,order_date date NOT NULL,product_title text NOT NULL,
      quantity numeric NOT NULL,unit text,unit_price_cents integer NOT NULL,line_gross_cents integer NOT NULL,
      commission_rate numeric NOT NULL,commission_cents integer NOT NULL,net_cents integer NOT NULL,
      line_order integer NOT NULL,vat_rate integer,vat_amount_cents integer,ex_vat_cents integer);
    CREATE TABLE invoice_sequence(year integer PRIMARY KEY,last_number integer NOT NULL);
    CREATE FUNCTION next_invoice_number() RETURNS text LANGUAGE plpgsql AS $$
      DECLARE n integer; BEGIN
        INSERT INTO invoice_sequence VALUES(2020,1) ON CONFLICT(year) DO UPDATE
          SET last_number=invoice_sequence.last_number+1 RETURNING last_number INTO n;
        RETURN 'FIXTURE-'||n; END $$;
    GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
    GRANT SELECT,INSERT,UPDATE ON invoices,invoice_lines TO service_role;
    GRANT SELECT,UPDATE ON orders,sellers,listings TO service_role;
    GRANT SELECT,INSERT,UPDATE ON invoice_sequence TO service_role;
    INSERT INTO sellers VALUES('${reviewIds.seller}',NULL,'Fixture producer','Fixture Ltd',NULL,NULL,NULL,NULL,
      'nonfunctional-fixture',true,'2.0','courier'),
      ('${reviewIds.other}',NULL,'Other fixture','Other Ltd',NULL,NULL,NULL,NULL,'other-fixture',true,'2.0','locker');
    INSERT INTO listings VALUES('${reviewIds.listing}',5);
  `);
  // Supabase grants privileges to these roles automatically on new objects.
  // Apply defaults before migration so tests cannot assume an empty ACL.
  await db.exec(`
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
  `);
  await db.exec(readFileSync(resolve(process.cwd(), "../../supabase/migrations/202612210001_invoice_reviews.sql"), "utf8"));
  return db;
}
export async function seedReviewOrder(db: PGlite, items: unknown, id = reviewIds.order) {
  await db.query(`INSERT INTO orders VALUES($1,'FIXTURE-ORDER','2020-01-05T12:00:00Z',$2::jsonb,'paid',2000,20,0,0)`,
    [id, JSON.stringify(items)]);
}
export async function withReviewBackend(db: PGlite, run: (client: ReturnType<typeof createClient>) => Promise<void>,
  admin: boolean | "spoofed" = true) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://example.invalid") throw new Error("Offline review fixture forbids network");
    if (url.pathname === "/auth/v1/user") return Response.json({
      id: reviewIds.actor, app_metadata: { is_super_admin: admin === true },
      user_metadata: { is_super_admin: admin === "spoofed" },
    });
    if (url.pathname === "/rest/v1/push_subscriptions") return Response.json([]);
    if (url.pathname === "/rest/v1/orders") return Response.json((await db.query("SELECT id,paid_at FROM orders WHERE payment_status='paid' ORDER BY id")).rows);
    if (url.pathname === "/rest/v1/invoice_review_periods") return Response.json((await db.query("SELECT period_start::text FROM invoice_review_periods ORDER BY period_start")).rows);
    const rpc = url.pathname.split("/").pop();
    const body = JSON.parse(String(init?.body ?? "{}"));
    try {
      if (rpc === "invoice_review_snapshot") {
        const result = await db.query<{ result: unknown }>("SELECT public.invoice_review_snapshot($1::date) result", [body.p_period]);
        return Response.json(result.rows[0].result);
      }
      if (rpc === "invoice_review_mutate") {
        const result = await db.query<{ result: unknown }>(`SELECT public.invoice_review_mutate(
          $1::date,$2::integer,$3::text,$4::text,$5::uuid,$6::text,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb) result`,
        [body.p_period,body.p_revision,body.p_source_version,body.p_action,body.p_actor ?? null,body.p_reason ?? "",
          JSON.stringify(body.p_edits ?? []),JSON.stringify(body.p_keys ?? []),
          body.p_invoice ? JSON.stringify(body.p_invoice) : null,JSON.stringify(body.p_lines ?? [])]);
        return Response.json(result.rows[0].result);
      }
      throw new Error("Unexpected review fixture request");
    } catch (error) {
      return Response.json({ code: (error as { code?: string }).code ?? "XX000", message: "Synthetic transaction refused" }, { status: 400 });
    }
  };
  try { await run(createClient("https://example.invalid", "nonfunctional-review-service")); }
  finally { globalThis.fetch = original; }
}
