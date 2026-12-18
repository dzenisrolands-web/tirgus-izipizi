-- READ ONLY. Run against a DB clone before applying 202612170001_order_tracking.
-- Does not inspect orders, buyer details, PINs, tokens or environment secrets.
-- Rollout: validate clone + backup, apply migration, set SCHEMA_READY=true,
-- configure a separate 32+ character signing secret, enable enrollment in preview,
-- then validate delivery providers before enabling notifications.
-- Rollback enrollment only: ENABLED=false; keep SCHEMA_READY=true and the key so
-- previously enrolled orders remain protected and accessible. Do not drop history.
WITH required(table_name,column_name) AS (VALUES
  ('orders','id'),('orders','order_number'),('orders','status'),('orders','payment_status'),
  ('orders','created_at'),('orders','paid_at'),('orders','items'),('orders','seller_ids'),
  ('orders','delivery_type'),('orders','delivery_info'),('orders','locker_code'),
  ('orders','seller_confirmations'),('orders','buyer_id'),
  ('sellers','id'),('sellers','user_id'),('sellers','name'),('sellers','farm_name'),('sellers','home_locker_ids')
)
SELECT r.table_name,r.column_name,c.data_type,c.udt_name,c.is_nullable,
  c.column_name IS NULL AS missing
FROM required r LEFT JOIN information_schema.columns c
  ON c.table_schema='public' AND c.table_name=r.table_name AND c.column_name=r.column_name
ORDER BY r.table_name,r.column_name;

SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_policies WHERE schemaname='public' AND tablename='orders' ORDER BY policyname;

SELECT t.tgname,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t WHERE t.tgrelid=to_regclass('public.orders') AND NOT t.tgisinternal ORDER BY t.tgname;

SELECT to_regclass('public.order_tracking_orders') AS tracking_orders,
  to_regclass('public.order_tracking_shipments') AS tracking_shipments,
  to_regclass('public.marketplace_reservations_v1') AS existing_lifecycle_reservations;
