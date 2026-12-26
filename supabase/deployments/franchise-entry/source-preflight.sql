-- SELECT only. Review before applying the source migration; contains no contact rows.
SELECT jsonb_build_object(
  'applicationsExist',to_regclass('public.marketplace_partner_applications') IS NOT NULL,
  'membershipsExist',to_regclass('public.marketplace_partner_memberships') IS NOT NULL,
  'auditExists',to_regclass('public.marketplace_partner_audit') IS NOT NULL,
  'submitExists',to_regprocedure('public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer)') IS NOT NULL,
  'sourceAlreadyExists',EXISTS(
    SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.marketplace_partner_applications') AND attname='source' AND NOT attisdropped
  ),
  'legacyNameAlreadyExists',to_regprocedure('public.marketplace_partner_submit_v1(uuid,text,jsonb,uuid,integer)') IS NOT NULL
) AS source_preflight;
