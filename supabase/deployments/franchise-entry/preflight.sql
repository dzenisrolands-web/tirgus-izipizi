-- SELECT only. Run with the official CLI's --read-only flag.
-- No customer/partner records, credentials, or auth.users contents are read.
SELECT jsonb_build_object(
  'version', 'franchise-entry-v1',
  'query_role', current_user,
  'auth_user_id_uuid', EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid = to_regclass('auth.users')
      AND a.attname = 'id' AND a.atttypid = 'uuid'::regtype AND NOT a.attisdropped
  ),
  'roles', (
    SELECT jsonb_agg(jsonb_build_object('name', rolname, 'bypass_rls', rolbypassrls))
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
  ),
  'existing_entry_relations', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('name', c.relname, 'kind', c.relkind, 'rls', c.relrowsecurity))
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname LIKE 'marketplace_partner_%'
  ), '[]'::jsonb),
  'existing_entry_functions', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('name', p.proname, 'arguments', pg_get_function_identity_arguments(p.oid)))
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'marketplace_partner_%'
  ), '[]'::jsonb),
  'legacy_franchise_relations', COALESCE((
    SELECT jsonb_agg(c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('franchise_partners', 'franchise_applications', 'franchise_shares')
  ), '[]'::jsonb),
  'public_default_acls', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('object_type', d.defaclobjtype, 'acl', d.defaclacl::text))
    FROM pg_default_acl d
    WHERE d.defaclnamespace IN (0, (SELECT oid FROM pg_namespace WHERE nspname = 'public'))
  ), '[]'::jsonb)
) AS preflight;
