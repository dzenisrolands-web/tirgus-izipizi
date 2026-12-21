-- SELECT only. Catalog checks, no customer rows, no migrations.
WITH required(table_name,column_name,expected_type) AS (
  VALUES ('orders','id','uuid'),('orders','items','jsonb'),('orders','paid_at','timestamp with time zone'),
    ('orders','total_cents','integer'),('orders','total_amount','numeric'),('orders','delivery_fee','numeric'),
    ('orders','promo_discount_cents','integer'),('orders','payment_status','text'),
    ('invoices','seller_id','uuid'),('invoices','period_start','date'),('invoices','total_gross_cents','integer'),
    ('invoices','total_commission_cents','integer'),('invoices','commission_vat_cents','integer'),
    ('invoices','total_net_cents','integer'),('invoice_lines','quantity','numeric'),
    ('invoice_lines','order_id','uuid'),('sellers','self_billing_agreed','boolean'),
    ('sellers','self_billing_agreement_version','text'),('listings','vat_rate','integer')
), issues AS (
  SELECT r.table_name||'.'||r.column_name||': expected '||r.expected_type AS issue
  FROM required r LEFT JOIN information_schema.columns c
    ON c.table_schema='public' AND c.table_name=r.table_name AND c.column_name=r.column_name
  WHERE c.data_type IS DISTINCT FROM r.expected_type
  UNION ALL SELECT 'next_invoice_number() missing'
    WHERE to_regprocedure('public.next_invoice_number()') IS NULL
  UNION ALL SELECT 'service_role needs SELECT/UPDATE on '||name
    FROM unnest(ARRAY['orders','sellers','listings','invoices']) name
    WHERE NOT (has_table_privilege('service_role','public.'||name,'SELECT')
      AND has_table_privilege('service_role','public.'||name,'UPDATE'))
  UNION ALL SELECT 'seller/period uniqueness missing'
    WHERE NOT EXISTS(SELECT 1 FROM pg_constraint
      WHERE conrelid='public.invoices'::regclass AND contype='u'
        AND pg_get_constraintdef(oid)='UNIQUE (seller_id, period_start, period_end)')
)
SELECT NOT EXISTS(SELECT 1 FROM issues) AS prerequisites_ready,
  coalesce((SELECT jsonb_agg(issue) FROM issues),'[]'::jsonb) AS issues,
  to_regprocedure('public.invoice_review_snapshot(date)') IS NOT NULL AS review_schema_installed,
  to_regprocedure('public.invoice_review_mutate(date,integer,text,text,uuid,text,jsonb,jsonb,jsonb,jsonb)') IS NOT NULL AS atomic_writer_installed;
