-- Apply only after reviewed 202612220001_franchise_entry.sql. Not auto-deployed.
BEGIN;

ALTER TABLE public.marketplace_partner_applications
  ADD COLUMN source text CHECK (source IS NULL OR source = 'tirgus');

CREATE OR REPLACE FUNCTION public.marketplace_partner_application_json(p public.marketplace_partner_applications)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'contactName', p.contact_name, 'phone', p.phone, 'city', p.city,
    'interest', p.interest, 'company', p.company, 'message', p.message,
    'consentVersion', p.consent_version, 'status', p.status, 'revision', p.revision,
    'submittedAt', p.submitted_at, 'updatedAt', p.updated_at, 'decisionReason', p.decision_reason,
    'source', p.source
  );
$$;

ALTER FUNCTION public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer)
  RENAME TO marketplace_partner_submit_v1;
REVOKE ALL ON FUNCTION public.marketplace_partner_submit_v1(uuid,text,jsonb,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.marketplace_partner_submit(
  p_user_id uuid, p_email text, p_payload jsonb, p_request_id uuid, p_expected_revision integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  old_source text;
  requested_source text;
  old_request uuid;
  is_new_request boolean;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR p_payload ? 'source' AND (
      jsonb_typeof(p_payload->'source') NOT IN ('string','null')
      OR p_payload->>'source' IS NOT NULL AND p_payload->>'source' <> 'tirgus'
    )
  THEN RAISE EXCEPTION USING ERRCODE='P2001', MESSAGE='Invalid application source'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('partner:' || p_user_id::text, 0));
  SELECT source,last_request_id INTO old_source,old_request
    FROM public.marketplace_partner_applications WHERE user_id=p_user_id FOR UPDATE;
  requested_source := CASE WHEN p_payload ? 'source' THEN p_payload->>'source' ELSE old_source END;
  IF old_request = p_request_id AND old_source IS DISTINCT FROM requested_source THEN
    RAISE EXCEPTION USING ERRCODE='P2002', MESSAGE='Request source conflict';
  END IF;
  is_new_request := NOT EXISTS(SELECT 1 FROM public.marketplace_partner_audit WHERE request_id=p_request_id);
  -- Preserve the reviewed v1 validation, idempotency, locking and atomic audit.
  PERFORM public.marketplace_partner_submit_v1(
    p_user_id,p_email,p_payload-'source',p_request_id,p_expected_revision
  );
  UPDATE public.marketplace_partner_applications SET source=requested_source
    WHERE user_id=p_user_id AND last_request_id=p_request_id AND source IS DISTINCT FROM requested_source;
  RETURN public.marketplace_partner_state(p_user_id) || jsonb_build_object('submissionCreated',is_new_request);
END $$;

CREATE OR REPLACE FUNCTION public.marketplace_partner_ready()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM source FROM public.marketplace_partner_applications LIMIT 0;
  PERFORM user_id FROM public.marketplace_partner_memberships LIMIT 0;
  PERFORM request_id FROM public.marketplace_partner_audit LIMIT 0;
  IF to_regprocedure('public.marketplace_partner_submit_v1(uuid,text,jsonb,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'Missing reviewed submission implementation';
  END IF;
  RETURN jsonb_build_object('ready',true,'version','franchise-entry-v2');
END $$;

REVOKE ALL ON FUNCTION public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer) TO service_role;
REVOKE ALL ON FUNCTION public.marketplace_partner_application_json(public.marketplace_partner_applications)
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
