-- REVIEW BEFORE EXECUTION. Run only with the official CLI's --read-only flag.
-- No DDL, data changes, contact fields, bank accounts or customer records returned.
-- query_to_xml below executes fixed aggregate SELECTs only, never arbitrary SQL.
-- Counts/sums are labelled visible: RLS may restrict the current read-only role.
WITH query_role AS (
  SELECT oid,rolname,rolbypassrls,rolsuper
  FROM pg_roles WHERE rolname=current_user
), relations AS (
  SELECT c.oid,n.nspname,c.relname,c.relkind,c.relowner,
    c.relrowsecurity,c.relforcerowsecurity,c.relacl,
    has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
    CASE WHEN c.relname='franchise_shares' THEN 'shares_pct'
      WHEN c.relname='fr_shares' THEN 'share_pct' END AS share_column
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p','v','m') AND (
    n.nspname='public' AND (
      c.relname ~ '^fr_' OR c.relname ~ '^marketplace_partner_'
      OR c.relname IN ('franchise_shares','franchise_partners','franchise_applications','pakomati')
    ) OR n.nspname='supabase_migrations' AND c.relname='schema_migrations'
  )
), aggregates AS MATERIALIZED (
  SELECT r.*,
    CASE WHEN r.can_select AND r.relkind IN ('r','p') THEN query_to_xml(
      format('SELECT count(*)::bigint AS row_count FROM %I.%I',r.nspname,r.relname),
      true,false,''
    ) END AS count_xml,
    CASE WHEN r.can_select AND r.relkind IN ('r','p') AND r.share_column IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
        WHERE a.attrelid=r.oid AND a.attname=r.share_column AND NOT a.attisdropped
          AND t.typcategory='N'
      )
    THEN query_to_xml(
      format('SELECT coalesce(sum(%I),0)::text AS percentage_sum FROM %I.%I',
        r.share_column,r.nspname,r.relname),
      true,false,''
    ) END AS share_xml
  FROM relations r
)
SELECT jsonb_build_object(
  'purpose','native-partner-cabinet-preflight',
  'database',current_database(),
  'query_role',current_user,
  'read_only',current_setting('transaction_read_only'),
  'query_role_bypasses_rls',COALESCE((SELECT rolbypassrls OR rolsuper FROM query_role),false),
  'auth_user_id_uuid',EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('auth.users')
      AND attname='id' AND atttypid='uuid'::regtype AND NOT attisdropped
  ),
  'relations',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',r.nspname,'name',r.relname,'kind',r.relkind,
      'rls',r.relrowsecurity,'force_rls',r.relforcerowsecurity,
      'acl',r.relacl::text,'can_select_as_query_role',r.can_select,
      'visible_row_count',((xpath('/table/row/row_count/text()',r.count_xml))[1])::text::bigint,
      'visible_share_pct_sum_across_rows',((xpath('/table/row/percentage_sum/text()',r.share_xml))[1])::text,
      'counts_authoritative_for_query_role',r.can_select AND r.relkind IN ('r','p') AND (
        NOT r.relrowsecurity
        OR COALESCE((SELECT rolbypassrls OR rolsuper FROM query_role),false)
        OR pg_has_role(current_user,r.relowner,'USAGE') AND NOT r.relforcerowsecurity
      )
    ) ORDER BY r.nspname,r.relname) FROM aggregates r
  ),'[]'::jsonb),
  'columns',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',r.nspname,'table',r.relname,'name',a.attname,
      'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull
    ) ORDER BY r.nspname,r.relname,a.attnum)
    FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid
    WHERE a.attnum>0 AND NOT a.attisdropped
  ),'[]'::jsonb),
  'functions',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
      'security_definer',p.prosecdef,'search_path',(
        SELECT setting FROM unnest(p.proconfig) setting WHERE setting LIKE 'search_path=%' LIMIT 1
      ),'acl',p.proacl::text
    ) ORDER BY p.proname,p.oid)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND (p.proname ~ '^fr_' OR p.proname ~ '^marketplace_partner_' OR p.proname='is_super_admin')
  ),'[]'::jsonb),
  'policy_metadata',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',r.nspname,'table',r.relname,'name',p.polname,'command',p.polcmd,
      'roles',p.polroles,'permissive',p.polpermissive
    ) ORDER BY r.nspname,r.relname,p.polname)
    FROM relations r JOIN pg_policy p ON p.polrelid=r.oid
  ),'[]'::jsonb),
  'storage_bucket_table_exists',EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='storage' AND c.relname='buckets'),
  'interpretation','Visible counts may be RLS-filtered. Never infer that all shares are free from empty, missing or non-authoritative results. Percentage scales require reviewed conversion.'
) AS preflight;
