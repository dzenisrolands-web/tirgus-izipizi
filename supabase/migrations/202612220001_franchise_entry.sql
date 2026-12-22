-- First installation only; run preflight.sql and review before applying.
-- No changes to existing auth triggers, profiles, sellers, orders or franchise_*.
BEGIN;

CREATE TABLE public.marketplace_partner_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  contact_name text NOT NULL CHECK (char_length(contact_name) BETWEEN 1 AND 120),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 40),
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 120),
  interest text NOT NULL CHECK (interest IN ('new-point', 'existing-point', 'community')),
  company text NOT NULL DEFAULT '' CHECK (char_length(company) <= 200),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  consent_version text NOT NULL CHECK (consent_version = 'franchise-contact-v1'),
  consented_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  decision_reason text CHECK (char_length(decision_reason) <= 1000),
  last_request_id uuid NOT NULL,
  last_submit_payload jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX marketplace_partner_applications_queue
  ON public.marketplace_partner_applications(submitted_at DESC, id DESC);

CREATE TABLE public.marketplace_partner_memberships (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  application_id uuid NOT NULL UNIQUE REFERENCES public.marketplace_partner_applications(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('active', 'suspended')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.marketplace_partner_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Deliberately no cascading FK: account deletion must neither erase the audit
  -- nor be blocked by it. Contact/form data is not copied into audit rows.
  application_id uuid NOT NULL,
  subject_user_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('submit', 'approve', 'reject', 'suspend', 'resume')),
  request_id uuid NOT NULL UNIQUE,
  request_data jsonb NOT NULL,
  before_value jsonb NOT NULL,
  after_value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marketplace_partner_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_partner_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_partner_audit ENABLE ROW LEVEL SECURITY;

-- Supabase default ACLs grant browser and service roles broad access. Remove
-- ALL inherited table privileges. Only narrowly granted definer RPCs may act.
REVOKE ALL ON public.marketplace_partner_applications,
  public.marketplace_partner_memberships, public.marketplace_partner_audit
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.marketplace_partner_audit_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Partner audit is append-only';
END $$;
CREATE TRIGGER marketplace_partner_audit_append_only
BEFORE UPDATE OR DELETE ON public.marketplace_partner_audit
FOR EACH ROW EXECUTE FUNCTION public.marketplace_partner_audit_immutable();

CREATE FUNCTION public.marketplace_partner_application_json(p public.marketplace_partner_applications)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'contactName', p.contact_name, 'phone', p.phone, 'city', p.city,
    'interest', p.interest, 'company', p.company, 'message', p.message,
    'consentVersion', p.consent_version, 'status', p.status, 'revision', p.revision,
    'submittedAt', p.submitted_at, 'updatedAt', p.updated_at, 'decisionReason', p.decision_reason
  );
$$;

CREATE FUNCTION public.marketplace_partner_ready()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM id FROM public.marketplace_partner_applications LIMIT 0;
  PERFORM user_id FROM public.marketplace_partner_memberships LIMIT 0;
  PERFORM request_id FROM public.marketplace_partner_audit LIMIT 0;
  RETURN jsonb_build_object('ready', true, 'version', 'franchise-entry-v1');
END $$;

CREATE FUNCTION public.marketplace_partner_state(p_user_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'application', (
      SELECT public.marketplace_partner_application_json(a)
      FROM public.marketplace_partner_applications a WHERE a.user_id = p_user_id
    ),
    'membership', (
      SELECT jsonb_build_object('status', m.status, 'updatedAt', m.updated_at)
      FROM public.marketplace_partner_memberships m WHERE m.user_id = p_user_id
    )
  );
$$;

CREATE FUNCTION public.marketplace_partner_submit(
  p_user_id uuid, p_email text, p_payload jsonb, p_request_id uuid, p_expected_revision integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  a public.marketplace_partner_applications;
  prior public.marketplace_partner_audit;
  payload jsonb;
  previous jsonb;
  field text;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 0
    OR p_email IS NULL OR char_length(p_email) NOT BETWEEN 3 AND 254 OR position('@' IN p_email) < 2
    OR p_email ~ '[[:cntrl:]]'
    OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR p_payload->>'consentVersion' IS DISTINCT FROM 'franchise-contact-v1'
  THEN RAISE EXCEPTION USING ERRCODE = 'P2001', MESSAGE = 'Invalid application'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_payload) k
    WHERE k NOT IN ('contactName','phone','city','interest','company','message','consentVersion'))
  THEN RAISE EXCEPTION USING ERRCODE = 'P2001', MESSAGE = 'Unexpected application fields'; END IF;
  FOREACH field IN ARRAY ARRAY['contactName','phone','city','interest','company','message','consentVersion'] LOOP
    IF jsonb_typeof(p_payload->field) IS DISTINCT FROM 'string'
      OR regexp_replace(p_payload->>field, E'\n', '', 'g') ~ '[[:cntrl:]]'
      OR field <> 'message' AND p_payload->>field ~ '[[:cntrl:]]'
    THEN RAISE EXCEPTION USING ERRCODE = 'P2001', MESSAGE = 'Invalid text'; END IF;
  END LOOP;
  IF char_length(btrim(p_payload->>'contactName')) NOT BETWEEN 1 AND 120
    OR char_length(btrim(p_payload->>'phone')) NOT BETWEEN 6 AND 40
    OR char_length(btrim(p_payload->>'city')) NOT BETWEEN 1 AND 120
    OR p_payload->>'interest' NOT IN ('new-point','existing-point','community')
    OR char_length(p_payload->>'company') > 200 OR char_length(p_payload->>'message') > 2000
  THEN RAISE EXCEPTION USING ERRCODE = 'P2001', MESSAGE = 'Invalid application values'; END IF;

  payload := p_payload || jsonb_build_object('email', lower(btrim(p_email)));
  PERFORM pg_advisory_xact_lock(hashtextextended('partner:' || p_user_id::text, 0));
  SELECT * INTO a FROM public.marketplace_partner_applications WHERE user_id = p_user_id FOR UPDATE;
  SELECT * INTO prior FROM public.marketplace_partner_audit WHERE request_id = p_request_id;
  IF FOUND THEN
    IF prior.subject_user_id IS DISTINCT FROM p_user_id OR prior.action <> 'submit'
      OR a.last_request_id IS DISTINCT FROM p_request_id OR a.last_submit_payload IS DISTINCT FROM payload
      OR prior.request_data IS DISTINCT FROM jsonb_build_object('expectedRevision', p_expected_revision)
    THEN RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Request conflict'; END IF;
    RETURN public.marketplace_partner_state(p_user_id);
  END IF;

  previous := jsonb_build_object('status', a.status, 'revision', a.revision);
  IF a.id IS NULL THEN
    IF p_expected_revision <> 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Application changed';
    END IF;
    INSERT INTO public.marketplace_partner_applications
      (user_id,email,contact_name,phone,city,interest,company,message,consent_version,last_request_id,last_submit_payload)
    VALUES (p_user_id,lower(btrim(p_email)),btrim(p_payload->>'contactName'),btrim(p_payload->>'phone'),
      btrim(p_payload->>'city'),p_payload->>'interest',btrim(p_payload->>'company'),btrim(p_payload->>'message'),
      'franchise-contact-v1',p_request_id,payload)
    RETURNING * INTO a;
  ELSE
    IF a.revision <> p_expected_revision OR a.status <> 'rejected'
      OR EXISTS (SELECT 1 FROM public.marketplace_partner_memberships WHERE user_id = p_user_id)
    THEN RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Application changed'; END IF;
    IF a.submitted_at > now() - interval '60 seconds' THEN
      RAISE EXCEPTION USING ERRCODE = 'P2003', MESSAGE = 'Retry later';
    END IF;
    UPDATE public.marketplace_partner_applications SET
      email=lower(btrim(p_email)),contact_name=btrim(p_payload->>'contactName'),phone=btrim(p_payload->>'phone'),
      city=btrim(p_payload->>'city'),interest=p_payload->>'interest',company=btrim(p_payload->>'company'),
      message=btrim(p_payload->>'message'),consent_version='franchise-contact-v1',consented_at=now(),
      status='pending',revision=revision+1,decision_reason=NULL,last_request_id=p_request_id,
      last_submit_payload=payload,submitted_at=now(),updated_at=now()
    WHERE id=a.id RETURNING * INTO a;
  END IF;
  INSERT INTO public.marketplace_partner_audit
    (application_id,subject_user_id,actor_id,action,request_id,request_data,before_value,after_value)
  VALUES (a.id,p_user_id,p_user_id,'submit',p_request_id,jsonb_build_object('expectedRevision',p_expected_revision),
    previous,jsonb_build_object('status',a.status,'revision',a.revision));
  RETURN public.marketplace_partner_state(p_user_id);
END $$;

CREATE FUNCTION public.marketplace_partner_review(
  p_actor_id uuid, p_application_id uuid, p_action text, p_expected_revision integer,
  p_reason text, p_request_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  a public.marketplace_partner_applications;
  prior public.marketplace_partner_audit;
  member_status text;
  previous jsonb;
  request_data jsonb;
  next_state jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_application_id IS NULL OR p_request_id IS NULL
    OR p_expected_revision IS NULL OR p_expected_revision < 1
    OR p_action IS NULL OR p_action NOT IN ('approve','reject','suspend','resume')
    OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 3 AND 1000
    OR regexp_replace(p_reason,E'\n','','g') ~ '[[:cntrl:]]'
  THEN RAISE EXCEPTION USING ERRCODE='P2001', MESSAGE='Invalid decision'; END IF;
  SELECT * INTO a FROM public.marketplace_partner_applications WHERE id=p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P2004', MESSAGE='Application not found'; END IF;
  request_data := jsonb_build_object('expectedRevision',p_expected_revision,'reason',btrim(p_reason));
  SELECT * INTO prior FROM public.marketplace_partner_audit WHERE request_id=p_request_id;
  IF FOUND THEN
    IF prior.application_id<>a.id OR prior.actor_id<>p_actor_id OR prior.action<>p_action
      OR prior.request_data IS DISTINCT FROM request_data
    THEN RAISE EXCEPTION USING ERRCODE='P2002', MESSAGE='Request conflict'; END IF;
    RETURN public.marketplace_partner_state(a.user_id);
  END IF;
  IF a.revision<>p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE='P2002', MESSAGE='Application changed';
  END IF;
  SELECT status INTO member_status FROM public.marketplace_partner_memberships WHERE user_id=a.user_id FOR UPDATE;
  previous := jsonb_build_object('status',a.status,'revision',a.revision,'membership',member_status);
  IF p_action='approve' AND a.status='pending' AND member_status IS NULL THEN
    UPDATE public.marketplace_partner_applications SET status='approved',decision_reason=btrim(p_reason),
      revision=revision+1,updated_at=now() WHERE id=a.id;
    INSERT INTO public.marketplace_partner_memberships(user_id,application_id,status) VALUES(a.user_id,a.id,'active');
  ELSIF p_action='reject' AND a.status='pending' AND member_status IS NULL THEN
    UPDATE public.marketplace_partner_applications SET status='rejected',decision_reason=btrim(p_reason),
      revision=revision+1,updated_at=now() WHERE id=a.id;
  ELSIF (p_action='suspend' AND member_status='active' OR p_action='resume' AND member_status='suspended')
    AND a.status='approved' THEN
    UPDATE public.marketplace_partner_memberships
      SET status=CASE WHEN p_action='suspend' THEN 'suspended' ELSE 'active' END,updated_at=now()
      WHERE user_id=a.user_id;
    UPDATE public.marketplace_partner_applications SET decision_reason=btrim(p_reason),
      revision=revision+1,updated_at=now() WHERE id=a.id;
  ELSE RAISE EXCEPTION USING ERRCODE='P2002', MESSAGE='Decision is no longer available';
  END IF;
  next_state := public.marketplace_partner_state(a.user_id);
  INSERT INTO public.marketplace_partner_audit
    (application_id,subject_user_id,actor_id,action,request_id,request_data,before_value,after_value)
  VALUES(a.id,a.user_id,p_actor_id,p_action,p_request_id,request_data,previous,
    jsonb_build_object('status',next_state#>'{application,status}','revision',next_state#>'{application,revision}',
      'membership',next_state#>'{membership,status}'));
  RETURN next_state;
END $$;

CREATE FUNCTION public.marketplace_partner_list(p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT COALESCE(jsonb_agg(entry ORDER BY submitted_at DESC,id DESC),'[]'::jsonb)
  FROM (
    SELECT a.id,a.submitted_at,public.marketplace_partner_application_json(a) ||
      jsonb_build_object('email',a.email,'membershipStatus',m.status) AS entry
    FROM public.marketplace_partner_applications a
    LEFT JOIN public.marketplace_partner_memberships m ON m.user_id=a.user_id
    WHERE p_before IS NULL OR (a.submitted_at,a.id)<(p_before,p_before_id)
    ORDER BY a.submitted_at DESC,a.id DESC LIMIT 51
  ) page;
$$;

-- Explicitly revoke inherited EXECUTE even for the service role, then grant only
-- the five externally callable operations. Helpers/triggers remain owner-only.
REVOKE ALL ON FUNCTION public.marketplace_partner_audit_immutable(),
  public.marketplace_partner_application_json(public.marketplace_partner_applications),
  public.marketplace_partner_ready(),
  public.marketplace_partner_state(uuid),
  public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer),
  public.marketplace_partner_review(uuid,uuid,text,integer,text,uuid),
  public.marketplace_partner_list(timestamptz,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_partner_ready(),
  public.marketplace_partner_state(uuid),
  public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer),
  public.marketplace_partner_review(uuid,uuid,text,integer,text,uuid),
  public.marketplace_partner_list(timestamptz,uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
