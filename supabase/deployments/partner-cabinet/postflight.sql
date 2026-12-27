-- READ-ONLY. Run only after the separately approved cabinet migration.
-- Does not activate the cabinet, publish stock or return contacts/bank accounts.
BEGIN TRANSACTION READ ONLY;

SELECT current_setting('transaction_read_only') AS transaction_read_only,
  current_user AS inspecting_role;

SELECT revision,enabled,catalog_enabled,hold_days,vat_bps,require_approval,pending_max_active
FROM public.fr_settings;

SELECT c.relname AS relation,c.relrowsecurity AS rls_enabled,
  pg_get_userbyid(c.relowner) AS owner,
  has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS anon_raw_access,
  has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS authenticated_raw_access,
  has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS service_raw_access
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'fr\_%' ESCAPE '\'
ORDER BY c.relname;

SELECT p.proname AS function_name,pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer,p.proconfig AS fixed_configuration,
  has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
  has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND
  (p.proname LIKE 'fr\_%' ESCAPE '\' OR p.proname LIKE 'marketplace_partner_%')
ORDER BY p.proname,arguments;

SELECT c.relname AS relation,t.tgname AS trigger_name,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND NOT t.tgisinternal AND
  (c.relname LIKE 'fr\_%' ESCAPE '\' OR t.tgname IN ('fr_application_bridge','fr_membership_bridge'))
ORDER BY c.relname,t.tgname;

SELECT id,public,file_size_limit,allowed_mime_types FROM storage.buckets WHERE id='fr-lockers';
SELECT policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'fr_locker_%'
ORDER BY policyname;

SELECT count(*) AS unreconciled_lockers FROM public.fr_lockers WHERE NOT opening_balance_verified;
SELECT count(*) AS published_without_verified_opening_balance FROM public.fr_lockers
WHERE active AND for_sale AND NOT opening_balance_verified;
SELECT count(*) AS notification_rows_not_disabled FROM public.fr_notification_outbox WHERE status<>'disabled';

COMMIT;
