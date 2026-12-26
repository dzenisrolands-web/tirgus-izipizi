-- SELECT only, no partner/contact rows. Expected: ready=true, issues=[].
WITH tables AS (
  SELECT c.oid,c.relname,c.relrowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname IN (
    'marketplace_partner_applications','marketplace_partner_memberships','marketplace_partner_audit'
  )
), functions AS (
  SELECT p.oid,p.proname,p.prosecdef,p.proconfig
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN (
    'marketplace_partner_ready','marketplace_partner_state','marketplace_partner_submit',
    'marketplace_partner_review','marketplace_partner_list',
    'marketplace_partner_application_json','marketplace_partner_audit_immutable','marketplace_partner_submit_v1'
  )
), issues AS (
  SELECT 'Expected three entry tables' AS issue WHERE (SELECT count(*) FROM tables)<>3
  UNION ALL SELECT 'Expected eight entry functions' WHERE (SELECT count(*) FROM functions)<>8
  UNION ALL SELECT 'Source column missing or incorrect' WHERE NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.marketplace_partner_applications')
      AND attname='source' AND atttypid='text'::regtype AND NOT attisdropped
  )
  UNION ALL SELECT 'RLS disabled: '||relname FROM tables WHERE NOT relrowsecurity
  UNION ALL SELECT 'Unexpected raw grant: '||r.role||' / '||t.relname
    FROM tables t CROSS JOIN (VALUES('anon'),('authenticated'),('service_role')) r(role)
    WHERE has_table_privilege(r.role,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  UNION ALL SELECT 'Unexpected browser EXECUTE: '||r.role||' / '||f.proname
    FROM functions f CROSS JOIN (VALUES('anon'),('authenticated')) r(role)
    WHERE has_function_privilege(r.role,f.oid,'EXECUTE')
  UNION ALL SELECT 'Incorrect service EXECUTE: '||f.proname FROM functions f
    WHERE has_function_privilege('service_role',f.oid,'EXECUTE') IS DISTINCT FROM
      (f.proname NOT IN ('marketplace_partner_application_json','marketplace_partner_audit_immutable','marketplace_partner_submit_v1'))
  UNION ALL SELECT 'Incorrect function boundary: '||f.proname FROM functions f
    WHERE f.prosecdef IS DISTINCT FROM
      (f.proname NOT IN ('marketplace_partner_application_json','marketplace_partner_audit_immutable'))
      OR NOT COALESCE(f.proconfig @> ARRAY['search_path=pg_catalog'],false)
  UNION ALL SELECT 'Audit immutability trigger missing' WHERE NOT EXISTS (
    SELECT 1 FROM pg_trigger g
    WHERE g.tgrelid=to_regclass('public.marketplace_partner_audit')
      AND g.tgname='marketplace_partner_audit_append_only' AND g.tgenabled='O' AND NOT g.tgisinternal
  )
)
SELECT jsonb_build_object(
  'version','franchise-entry-v2','ready',NOT EXISTS(SELECT 1 FROM issues),
  'issues',COALESCE((SELECT jsonb_agg(issue) FROM issues),'[]'::jsonb)
) AS verification;
