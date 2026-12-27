-- REVIEW DRAFT. NOT APPROVED FOR PRODUCTION.
-- First installation after 202612220001 + 202612260001 only.
-- No historical balances are inferred, no orders/payment-provider tables change.
BEGIN;

DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname LIKE 'fr\_%' ESCAPE '\')
    OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname LIKE 'fr\_%' ESCAPE '\')
    OR to_regclass('public.franchise_shares') IS NOT NULL THEN
    RAISE EXCEPTION 'Not a clean first installation: review existing cabinet/legacy objects and prepare an explicit upgrade/import';
  END IF;
END $$;

CREATE TABLE public.fr_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  enabled boolean NOT NULL DEFAULT false,
  catalog_enabled boolean NOT NULL DEFAULT false,
  hold_days integer NOT NULL DEFAULT 7 CHECK(hold_days BETWEEN 1 AND 90),
  vat_bps integer NOT NULL DEFAULT 2100 CHECK(vat_bps BETWEEN 0 AND 10000),
  require_approval boolean NOT NULL DEFAULT false,
  pending_max_active integer NOT NULL DEFAULT 3 CHECK(pending_max_active BETWEEN 0 AND 20)
);
INSERT INTO public.fr_settings(singleton) VALUES(true);
CREATE TABLE public.fr_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  email text NOT NULL CHECK(char_length(email) BETWEEN 3 AND 254 AND email=lower(btrim(email))),
  full_name text NOT NULL CHECK(char_length(full_name) BETWEEN 1 AND 120),
  phone text NOT NULL DEFAULT '' CHECK(char_length(phone)<=40),
  city text NOT NULL DEFAULT '' CHECK(char_length(city)<=120),
  partner_type text NOT NULL DEFAULT 'person' CHECK(partner_type IN ('person','company')),
  company_name text NOT NULL DEFAULT '' CHECK(char_length(company_name)<=200),
  company_reg_no text NOT NULL DEFAULT '' CHECK(char_length(company_reg_no)<=40),
  address text NOT NULL DEFAULT '' CHECK(char_length(address)<=300),
  vat_payer boolean NOT NULL DEFAULT false,
  vat_no text NOT NULL DEFAULT '' CHECK(char_length(vat_no)<=40),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','suspended')),
  id_verified boolean NOT NULL DEFAULT false,
  id_method text NOT NULL DEFAULT '' CHECK(char_length(id_method)<=200),
  nda_signed_on date,
  iban text CHECK(iban IS NULL OR char_length(iban) BETWEEN 15 AND 34),
  bank_revision integer NOT NULL DEFAULT 0 CHECK(bank_revision>=0),
  bank_verified_revision integer,
  bank_changed_at timestamptz,
  consented_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(bank_verified_revision IS NULL OR bank_verified_revision=bank_revision)
);
CREATE UNIQUE INDEX fr_partners_email ON public.fr_partners(lower(email));
CREATE TABLE public.fr_lockers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 200),
  city text NOT NULL DEFAULT '' CHECK(char_length(city)<=120),
  address text NOT NULL DEFAULT '' CHECK(char_length(address)<=300),
  external_id text NOT NULL DEFAULT '' CHECK(char_length(external_id)<=100),
  description text NOT NULL DEFAULT '' CHECK(char_length(description)<=2000),
  status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','operating','closed')),
  active boolean NOT NULL DEFAULT true,
  for_sale boolean NOT NULL DEFAULT false,
  opening_balance_verified boolean NOT NULL DEFAULT false,
  share_total_bps integer NOT NULL CHECK(share_total_bps BETWEEN 1 AND 10000),
  price_per_percent_cents numeric(30,0) NOT NULL CHECK(price_per_percent_cents>0),
  min_share_bps integer NOT NULL DEFAULT 100 CHECK(min_share_bps BETWEEN 1 AND 10000 AND min_share_bps<=share_total_bps),
  compartments integer NOT NULL DEFAULT 0 CHECK(compartments BETWEEN 0 AND 10000),
  pallet_places integer NOT NULL DEFAULT 0 CHECK(pallet_places BETWEEN 0 AND 10000),
  pallet_price_cents numeric(30,0) NOT NULL DEFAULT 0 CHECK(pallet_price_cents>=0),
  plan_daily_parcels integer CHECK(plan_daily_parcels BETWEEN 0 AND 100000),
  max_daily_parcels integer CHECK(max_daily_parcels BETWEEN 0 AND 100000),
  average_parcel_cents numeric(30,0) CHECK(average_parcel_cents>=0),
  plan_pallets integer CHECK(plan_pallets BETWEEN 0 AND pallet_places),
  plan_other_cents numeric(30,0) CHECK(plan_other_cents>=0),
  photo_path text CHECK(photo_path IS NULL OR photo_path ~ '^[0-9a-f-]{36}\.webp$')
);
CREATE TABLE public.fr_extras (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  locker_id uuid NOT NULL REFERENCES public.fr_lockers(id),
  kind text NOT NULL CHECK(char_length(kind) BETWEEN 1 AND 100),
  places integer NOT NULL CHECK(places BETWEEN 0 AND 10000),
  price_cents numeric(30,0) NOT NULL CHECK(price_cents>=0),
  active boolean NOT NULL DEFAULT true,
  UNIQUE(id,locker_id)
);
CREATE SEQUENCE public.fr_reservation_number;
CREATE TABLE public.fr_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  number text NOT NULL UNIQUE DEFAULT ('FR-'||extract(year FROM current_date)::text||'-'||nextval('public.fr_reservation_number')::text),
  partner_id uuid NOT NULL REFERENCES public.fr_partners(id),
  locker_id uuid NOT NULL REFERENCES public.fr_lockers(id),
  share_bps integer NOT NULL CHECK(share_bps BETWEEN 1 AND 10000),
  price_per_percent_cents numeric(30,0) NOT NULL CHECK(price_per_percent_cents>0),
  net_cents numeric(30,0) NOT NULL CHECK(net_cents>0),
  vat_bps integer NOT NULL CHECK(vat_bps BETWEEN 0 AND 10000),
  vat_cents numeric(30,0) NOT NULL CHECK(vat_cents>=0),
  gross_cents numeric(30,0) NOT NULL CHECK(gross_cents=net_cents+vat_cents),
  received_cents numeric(30,0) NOT NULL DEFAULT 0 CHECK(received_cents BETWEEN 0 AND gross_cents),
  status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','contract','invoiced','paid','cancelled')),
  expires_at timestamptz NOT NULL,
  contract_no text NOT NULL DEFAULT '' CHECK(char_length(contract_no)<=100),
  contract_on date, start_on date, end_on date,
  invoice_no text NOT NULL DEFAULT '' CHECK(char_length(invoice_no)<=100),
  invoice_on date, due_on date, paid_on date,
  note text NOT NULL DEFAULT '' CHECK(char_length(note)<=1000),
  cancel_reason text NOT NULL DEFAULT '' CHECK(char_length(cancel_reason)<=1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(end_on IS NULL OR start_on IS NOT NULL AND end_on>=start_on)
);
CREATE INDEX fr_reservations_capacity ON public.fr_reservations(locker_id,status,expires_at);
CREATE INDEX fr_reservations_owner ON public.fr_reservations(partner_id);
CREATE TABLE public.fr_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  partner_id uuid NOT NULL REFERENCES public.fr_partners(id),
  locker_id uuid NOT NULL REFERENCES public.fr_lockers(id),
  share_bps integer NOT NULL CHECK(share_bps BETWEEN 1 AND 10000),
  investment_cents numeric(30,0) NOT NULL CHECK(investment_cents>=0),
  start_on date NOT NULL CHECK(start_on>='1900-01-01'::date),
  end_on date NOT NULL CHECK(end_on>=start_on AND end_on<='2100-12-31'::date),
  contract_no text NOT NULL CHECK(char_length(contract_no) BETWEEN 1 AND 100),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','ended')),
  reservation_id uuid UNIQUE REFERENCES public.fr_reservations(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fr_shares_owner ON public.fr_shares(partner_id);
CREATE INDEX fr_shares_capacity ON public.fr_shares(locker_id,start_on,end_on);
CREATE TABLE public.fr_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.fr_reservations(id),
  amount_cents numeric(30,0) NOT NULL CHECK(amount_cents<>0),
  paid_on date NOT NULL,
  reference text NOT NULL CHECK(char_length(reference) BETWEEN 1 AND 200),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(reservation_id,reference)
);
CREATE TABLE public.fr_monthly (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  locker_id uuid NOT NULL REFERENCES public.fr_lockers(id),
  month date NOT NULL CHECK(extract(day FROM month)=1),
  complete boolean NOT NULL DEFAULT false,
  data_until date NOT NULL,
  parcels integer NOT NULL CHECK(parcels BETWEEN 0 AND 10000000),
  parcel_revenue_cents numeric(30,0) NOT NULL CHECK(parcel_revenue_cents>=0),
  pallets_rented integer NOT NULL DEFAULT 0 CHECK(pallets_rented BETWEEN 0 AND 10000),
  pallet_price_cents numeric(30,0) NOT NULL DEFAULT 0 CHECK(pallet_price_cents>=0),
  pallet_capacity integer NOT NULL CHECK(pallet_capacity>=pallets_rented),
  other_revenue_cents numeric(30,0) NOT NULL DEFAULT 0,
  extras_revenue_cents numeric(30,0) NOT NULL DEFAULT 0 CHECK(extras_revenue_cents>=0),
  total_revenue_cents numeric(30,0) GENERATED ALWAYS AS
    (parcel_revenue_cents+pallets_rented*pallet_price_cents+extras_revenue_cents+other_revenue_cents) STORED,
  note text NOT NULL DEFAULT '' CHECK(char_length(note)<=1000),
  UNIQUE(locker_id,month),
  CHECK(data_until>=month AND data_until<(month+interval '1 month')::date),
  CHECK(NOT complete OR data_until=(month+interval '1 month - 1 day')::date)
);
CREATE TABLE public.fr_monthly_extras (
  monthly_id uuid NOT NULL REFERENCES public.fr_monthly(id),
  locker_id uuid NOT NULL,
  extra_id uuid NOT NULL,
  rented integer NOT NULL CHECK(rented BETWEEN 0 AND 10000),
  price_cents numeric(30,0) NOT NULL CHECK(price_cents>=0),
  capacity integer NOT NULL CHECK(capacity>=rented),
  PRIMARY KEY(monthly_id,extra_id),
  FOREIGN KEY(extra_id,locker_id) REFERENCES public.fr_extras(id,locker_id)
);
CREATE TABLE public.fr_monthly_versions (
  monthly_id uuid NOT NULL REFERENCES public.fr_monthly(id),
  revision integer NOT NULL,
  snapshot jsonb NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(monthly_id,revision)
);
CREATE TABLE public.fr_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  partner_id uuid NOT NULL REFERENCES public.fr_partners(id),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK(period_end>=period_start),
  kind text NOT NULL CHECK(kind IN ('regular','adjustment')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','paid')),
  amount_cents numeric(30,0) NOT NULL,
  vat_cents numeric(30,0) NOT NULL,
  gross_cents numeric(30,0) NOT NULL CHECK(gross_cents=amount_cents+vat_cents),
  vat_bps integer NOT NULL CHECK(vat_bps BETWEEN 0 AND 10000),
  tax_snapshot jsonb NOT NULL CHECK(jsonb_typeof(tax_snapshot)='object'),
  source_revision text NOT NULL,
  recipient_snapshot jsonb,
  bank_revision integer,
  paid_on date,
  reference text NOT NULL DEFAULT '' CHECK(char_length(reference)<=200),
  partner_invoice_no text NOT NULL DEFAULT '' CHECK(char_length(partner_invoice_no)<=100),
  calculation_version text NOT NULL DEFAULT 'daily-net-v1',
  CHECK(status<>'paid' OR paid_on IS NOT NULL AND reference<>'' AND recipient_snapshot IS NOT NULL),
  CHECK(extract(month FROM period_start) IN (1,7) AND extract(day FROM period_start)=1
    AND period_end=(period_start+interval '6 months - 1 day')::date)
);
CREATE UNIQUE INDEX fr_payout_unpaid_period ON public.fr_payouts(partner_id,period_start) WHERE status<>'paid';
CREATE UNIQUE INDEX fr_payout_regular_period ON public.fr_payouts(partner_id,period_start) WHERE kind='regular';
CREATE TABLE public.fr_payout_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES public.fr_payouts(id),
  locker_id uuid NOT NULL REFERENCES public.fr_lockers(id),
  amount_cents numeric(30,0) NOT NULL,
  source_revision text NOT NULL,
  UNIQUE(payout_id,locker_id)
);
CREATE TABLE public.fr_receipts (
  request_id uuid PRIMARY KEY, actor_id uuid NOT NULL, action text NOT NULL,
  request_hash bytea NOT NULL, entity_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.fr_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(), actor_id uuid,
  action text NOT NULL, entity_id uuid, detail jsonb NOT NULL
);
CREATE TABLE public.fr_notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.fr_receipts(request_id),
  partner_id uuid NOT NULL REFERENCES public.fr_partners(id),
  event text NOT NULL,
  entity_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'disabled' CHECK(status IN ('disabled','pending','sent','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id,partner_id,event)
);

-- RLS is intentionally deny-by-default. All browser financial access is via
-- explicit JWT-bound projections/commands, never broad table grants.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'fr\_%' ESCAPE '\' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.tablename);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',r.tablename);
  END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.fr_reservation_number,public.fr_audit_id_seq FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.fr_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=actor AND email_confirmed_at IS NOT NULL
    AND email IS NOT NULL AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  THEN RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Confirmed identity required'; END IF;
  RETURN actor;
END $$;
CREATE FUNCTION public.fr_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL
    AND raw_app_meta_data->'is_super_admin'='true'::jsonb);
$$;
CREATE FUNCTION public.fr_assert_keys(j jsonb, allowed text[]) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
  IF jsonb_typeof(j) IS DISTINCT FROM 'object' OR pg_column_size(j)>32768
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(j) k WHERE NOT(k=ANY(allowed)))
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid fields'; END IF;
END $$;
CREATE FUNCTION public.fr_text(j jsonb,k text,maxlen integer,minlen integer DEFAULT 0) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v text:=coalesce(j->>k,'');
BEGIN
  IF j ? k AND jsonb_typeof(j->k) IS DISTINCT FROM 'string'
    OR char_length(btrim(v)) NOT BETWEEN minlen AND maxlen
    OR regexp_replace(v,E'\n','','g') ~ '[[:cntrl:]]'
    OR k NOT IN ('reason','note','description') AND v ~ '[[:cntrl:]]'
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid text'; END IF;
  RETURN btrim(v);
END $$;
CREATE FUNCTION public.fr_int(j jsonb,k text,lo integer,hi integer,def integer DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v numeric;
BEGIN
  IF NOT(j ? k) THEN
    IF def IS NULL THEN RETURN NULL; END IF;
    RETURN def;
  END IF;
  IF jsonb_typeof(j->k) IS DISTINCT FROM 'number' OR (j->>k) !~ '^-?[0-9]{1,10}$'
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid integer'; END IF;
  v:=(j->>k)::numeric;
  IF v NOT BETWEEN lo AND hi THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Integer outside bounds'; END IF;
  RETURN v::integer;
END $$;
CREATE FUNCTION public.fr_money(j jsonb,k text,allow_negative boolean DEFAULT false,def text DEFAULT '0') RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v text:=CASE WHEN j ? k THEN j->>k ELSE def END;
BEGIN
  IF v IS NULL OR j ? k AND jsonb_typeof(j->k) IS DISTINCT FROM 'string'
    OR v !~ '^-?[0-9]{1,16}$' OR abs(v::numeric)>9000000000000000
    OR NOT allow_negative AND v::numeric<0
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid integer cents'; END IF;
  RETURN v::numeric;
END $$;
CREATE FUNCTION public.fr_bool(j jsonb,k text,def boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
  IF NOT(j ? k) THEN RETURN def; END IF;
  IF jsonb_typeof(j->k) IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid boolean'; END IF;
  RETURN (j->>k)::boolean;
END $$;
CREATE FUNCTION public.fr_date(j jsonb,k text,required boolean DEFAULT true) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v text:=j->>k; d date;
BEGIN
  IF (NOT(j ? k) OR j->k='null'::jsonb OR v='') AND NOT required THEN RETURN NULL; END IF;
  IF jsonb_typeof(j->k) IS DISTINCT FROM 'string' OR v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid date'; END IF;
  BEGIN d:=v::date; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
    RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid calendar date'; END;
  IF d NOT BETWEEN '1900-01-01'::date AND '2100-12-31'::date OR to_char(d,'YYYY-MM-DD')<>v
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Date outside bounds'; END IF;
  RETURN d;
END $$;
CREATE FUNCTION public.fr_uuid(j jsonb,k text,required boolean DEFAULT true) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v text:=j->>k;
BEGIN
  IF (NOT(j ? k) OR j->k='null'::jsonb OR v='') AND NOT required THEN RETURN NULL; END IF;
  IF jsonb_typeof(j->k) IS DISTINCT FROM 'string' OR v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid UUID'; END IF;
  RETURN v::uuid;
END $$;
CREATE FUNCTION public.fr_iban(v text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE s text:=upper(regexp_replace(coalesce(v,''),'[[:space:]]','','g'));
  rotated text; digit text; rem integer:=0; n integer; c text; lengths jsonb;
BEGIN
  IF s='' THEN RETURN NULL; END IF;
  -- Country lengths from the established IBAN format, not "21 digits" for all
  -- countries. Unsupported countries fail closed rather than guessing.
  lengths:='{"AL":28,"AD":24,"AT":20,"AZ":28,"BH":22,"BY":28,"BE":16,"BA":20,"BR":29,"BG":22,"CR":22,"HR":21,"CY":28,"CZ":24,"DK":18,"DO":28,"EG":29,"EE":20,"FO":18,"FI":18,"FR":27,"GE":22,"DE":22,"GI":23,"GR":27,"GL":18,"GT":28,"HU":28,"IS":26,"IE":22,"IL":23,"IT":27,"JO":30,"KZ":20,"XK":20,"KW":30,"LV":21,"LB":28,"LI":21,"LT":20,"LU":20,"MT":31,"MR":27,"MU":30,"MD":24,"MC":27,"ME":22,"NL":18,"MK":19,"NO":15,"PK":24,"PS":29,"PL":28,"PT":25,"QA":29,"RO":24,"LC":32,"SM":27,"ST":25,"SA":24,"RS":22,"SC":31,"SK":24,"SI":19,"ES":24,"SE":24,"CH":21,"TL":23,"TN":24,"TR":26,"UA":29,"AE":23,"GB":22,"VA":22,"VG":24}'::jsonb;
  IF s !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]+$' OR NOT(lengths ? left(s,2))
    OR length(s)<>(lengths->>left(s,2))::integer
    OR left(s,2)='LV' AND s !~ '^LV[0-9]{2}[A-Z]{4}[0-9]{13}$'
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid IBAN format'; END IF;
  rotated:=substr(s,5)||left(s,4);
  FOR n IN 1..length(rotated) LOOP
    c:=substr(rotated,n,1);
    digit:=CASE WHEN c BETWEEN 'A' AND 'Z' THEN (ascii(c)-55)::text ELSE c END;
    rem:=(rem*CASE WHEN length(digit)=2 THEN 100 ELSE 10 END+digit::integer)%97;
  END LOOP;
  IF rem<>1 THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid IBAN checksum'; END IF;
  RETURN s;
END $$;
CREATE FUNCTION public.fr_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Append-only financial record'; END $$;
CREATE TRIGGER fr_audit_immutable BEFORE UPDATE OR DELETE ON public.fr_audit FOR EACH ROW EXECUTE FUNCTION public.fr_immutable();
CREATE TRIGGER fr_payments_immutable BEFORE UPDATE OR DELETE ON public.fr_payments FOR EACH ROW EXECUTE FUNCTION public.fr_immutable();
CREATE TRIGGER fr_receipts_immutable BEFORE UPDATE OR DELETE ON public.fr_receipts FOR EACH ROW EXECUTE FUNCTION public.fr_immutable();
CREATE TRIGGER fr_monthly_versions_immutable BEFORE UPDATE OR DELETE ON public.fr_monthly_versions FOR EACH ROW EXECUTE FUNCTION public.fr_immutable();
CREATE FUNCTION public.fr_paid_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME='fr_payouts' THEN
    IF OLD.status='paid' THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Paid snapshot is immutable'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.fr_payouts WHERE id=OLD.payout_id AND status='paid') THEN
    RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Paid lines are immutable';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fr_paid_immutable BEFORE UPDATE OR DELETE ON public.fr_payouts FOR EACH ROW EXECUTE FUNCTION public.fr_paid_immutable();
CREATE TRIGGER fr_paid_lines_immutable BEFORE UPDATE OR DELETE ON public.fr_payout_lines FOR EACH ROW EXECUTE FUNCTION public.fr_paid_immutable();

-- All cabinet writes and the existing native submit/review entrypoints take
-- the same transaction lock. This deliberately stronger initial serialization
-- avoids inverse legacy/financial lock ordering; it never locks order tables.
ALTER FUNCTION public.marketplace_partner_review(uuid,uuid,text,integer,text,uuid) RENAME TO marketplace_partner_review_v2;
ALTER FUNCTION public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer) RENAME TO marketplace_partner_submit_v2;
REVOKE ALL ON FUNCTION public.marketplace_partner_review_v2(uuid,uuid,text,integer,text,uuid),
  public.marketplace_partner_submit_v2(uuid,text,jsonb,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.marketplace_partner_review(p_actor_id uuid,p_application_id uuid,p_action text,p_expected_revision integer,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('fr-ledger-command-v1',0));
  RETURN public.marketplace_partner_review_v2(p_actor_id,p_application_id,p_action,p_expected_revision,p_reason,p_request_id);
END $$;
CREATE FUNCTION public.marketplace_partner_submit(p_user_id uuid,p_email text,p_payload jsonb,p_request_id uuid,p_expected_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('fr-ledger-command-v1',0));
  RETURN public.marketplace_partner_submit_v2(p_user_id,p_email,p_payload,p_request_id,p_expected_revision);
END $$;
CREATE FUNCTION public.fr_native_status(u uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT CASE WHEN m.status='suspended' THEN 'suspended' WHEN a.status='rejected' THEN 'rejected'
    WHEN a.status='approved' AND m.status='active' THEN 'approved' ELSE 'pending' END
  FROM (SELECT u AS id) actor
  LEFT JOIN public.marketplace_partner_applications a ON a.user_id=actor.id
  LEFT JOIN public.marketplace_partner_memberships m ON m.user_id=actor.id;
$$;
CREATE FUNCTION public.fr_bridge_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE u uuid; next_status text;
BEGIN
  u:=CASE WHEN TG_OP='DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  next_status:=public.fr_native_status(u);
  UPDATE public.fr_partners SET status=next_status,revision=revision+1
    WHERE auth_user_id=u AND status IS DISTINCT FROM next_status;
  RETURN NULL;
END $$;
CREATE TRIGGER fr_application_bridge AFTER INSERT OR UPDATE OR DELETE ON public.marketplace_partner_applications
  FOR EACH ROW EXECUTE FUNCTION public.fr_bridge_status();
CREATE TRIGGER fr_membership_bridge AFTER INSERT OR UPDATE OR DELETE ON public.marketplace_partner_memberships
  FOR EACH ROW EXECUTE FUNCTION public.fr_bridge_status();

CREATE FUNCTION public.fr_capacity_used(l uuid,d1 date DEFAULT current_date,d2 date DEFAULT '2100-12-31',exclude_reservation uuid DEFAULT NULL)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH allocations AS (
    SELECT start_on AS d1,end_on AS d2,share_bps AS bps FROM public.fr_shares
      WHERE locker_id=l AND start_on<=d2 AND end_on>=d1
    UNION ALL
    SELECT coalesce(start_on,current_date),coalesce(end_on,'2100-12-31'::date),share_bps FROM public.fr_reservations
      WHERE locker_id=l AND status IN ('reserved','contract','invoiced')
        AND (expires_at>now() OR received_cents>0) AND id IS DISTINCT FROM exclude_reservation
        AND coalesce(start_on,current_date)<=d2 AND coalesce(end_on,'2100-12-31'::date)>=d1
  ), points AS (
    SELECT d1 AS d UNION SELECT greatest(a.d1,d1) FROM allocations a
  )
  SELECT coalesce(max((SELECT coalesce(sum(a.bps),0) FROM allocations a WHERE a.d1<=p.d AND a.d2>=p.d)),0)::integer
  FROM points p WHERE p.d BETWEEN d1 AND d2;
$$;
CREATE FUNCTION public.fr_can_financial(p public.fr_partners) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT p.id IS NOT NULL AND p.status='approved' AND p.id_verified AND p.nda_signed_on IS NOT NULL
    AND p.nda_signed_on<=current_date AND (p.auth_user_id IS NULL OR public.fr_native_status(p.auth_user_id)='approved')
    AND (p.partner_type='person' OR p.company_name<>'' AND p.company_reg_no<>'' AND p.address<>'')
    AND (NOT p.vat_payer OR p.vat_no<>'');
$$;
CREATE FUNCTION public.fr_earning_rows(d1 date DEFAULT '1900-01-01',d2 date DEFAULT current_date)
RETURNS TABLE(partner_id uuid,locker_id uuid,month date,complete boolean,data_until date,parcels integer,
  locker_revenue_cents numeric,partner_revenue_cents numeric,share_bps integer,source_revision text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT s.partner_id,m.locker_id,m.month,m.complete,m.data_until,m.parcels,m.total_revenue_cents,
    round(sum(m.total_revenue_cents*s.share_bps*
      greatest(0,least(s.end_on,m.data_until,d2)-greatest(s.start_on,m.month,d1)+1)::numeric)
      /(10000*CASE WHEN m.complete THEN extract(day FROM m.month+interval '1 month - 1 day') ELSE extract(day FROM m.data_until) END),0),
    round(sum(s.share_bps*greatest(0,least(s.end_on,m.data_until,d2)-greatest(s.start_on,m.month,d1)+1))::numeric
      /CASE WHEN m.complete THEN extract(day FROM m.month+interval '1 month - 1 day') ELSE extract(day FROM m.data_until) END)::integer,
    string_agg(m.id::text||':'||m.revision::text||':'||s.id::text||':'||s.revision::text,',' ORDER BY s.id)
  FROM public.fr_monthly m JOIN public.fr_shares s ON s.locker_id=m.locker_id
    AND s.start_on<=least(m.data_until,d2) AND s.end_on>=greatest(m.month,d1)
  WHERE m.month<=d2 AND m.data_until>=d1
  GROUP BY s.partner_id,m.locker_id,m.month,m.complete,m.data_until,m.parcels,m.total_revenue_cents;
$$;
CREATE FUNCTION public.fr_period_complete(d1 date,d2 date,p_partner uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT d2<current_date AND NOT EXISTS (
    SELECT 1 FROM public.fr_shares s
    CROSS JOIN LATERAL generate_series(date_trunc('month',greatest(s.start_on,d1)),
      date_trunc('month',least(s.end_on,d2)),interval '1 month') mon
    LEFT JOIN public.fr_monthly m ON m.locker_id=s.locker_id AND m.month=mon::date
    WHERE s.start_on<=d2 AND s.end_on>=d1 AND (p_partner IS NULL OR s.partner_id=p_partner)
      AND (m.id IS NULL OR NOT m.complete OR m.data_until<>(mon+interval '1 month - 1 day')::date)
  );
$$;

CREATE FUNCTION public.fr_generate_payouts(d1 date,d2 date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.fr_partners; po public.fr_payouts; total numeric; tax numeric; rate integer;
  already numeric; already_tax numeric; fingerprint text; has_paid boolean; tax_info jsonb;
BEGIN
  IF NOT public.fr_period_complete(d1,d2) THEN
    RAISE EXCEPTION USING ERRCODE='P3006',MESSAGE='Closed period with complete monthly data required';
  END IF;
  FOR p IN SELECT * FROM public.fr_partners WHERE id IN (
    SELECT partner_id FROM public.fr_shares WHERE start_on<=d2 AND end_on>=d1
    UNION SELECT partner_id FROM public.fr_payouts WHERE period_start=d1
  ) ORDER BY id LOOP
    SELECT coalesce(sum(partner_revenue_cents),0),
      encode(sha256(convert_to(coalesce(string_agg(source_revision||':'||partner_revenue_cents::text,';' ORDER BY locker_id,month),''),'UTF8')),'hex')
      INTO total,fingerprint FROM public.fr_earning_rows(d1,d2) WHERE partner_id=p.id;
    SELECT count(*)>0,coalesce(sum(amount_cents),0),coalesce(sum(vat_cents),0)
      INTO has_paid,already,already_tax FROM public.fr_payouts WHERE partner_id=p.id AND period_start=d1 AND status='paid';
    IF has_paid THEN
      SELECT vat_bps,tax_snapshot INTO rate,tax_info FROM public.fr_payouts
        WHERE partner_id=p.id AND period_start=d1 AND status='paid' ORDER BY kind DESC,id LIMIT 1;
    ELSE
      SELECT CASE WHEN p.vat_payer THEN vat_bps ELSE 0 END INTO rate FROM public.fr_settings;
      tax_info:=jsonb_build_object('vatPayer',p.vat_payer,'vatNo',p.vat_no,'companyRegNo',p.company_reg_no);
    END IF;
    tax:=round(total*rate/10000,0)-already_tax;
    total:=total-already;
    SELECT * INTO po FROM public.fr_payouts WHERE partner_id=p.id AND period_start=d1 AND status<>'paid';
    IF po.id IS NOT NULL THEN
      IF po.amount_cents IS DISTINCT FROM total OR po.vat_cents IS DISTINCT FROM tax
        OR po.source_revision IS DISTINCT FROM fingerprint OR po.vat_bps IS DISTINCT FROM rate OR po.tax_snapshot IS DISTINCT FROM tax_info THEN
        UPDATE public.fr_payouts SET amount_cents=total,vat_cents=tax,gross_cents=total+tax,
          vat_bps=rate,tax_snapshot=tax_info,source_revision=fingerprint,status='draft',revision=revision+1 WHERE id=po.id RETURNING * INTO po;
      END IF;
    ELSIF NOT has_paid OR total<>0 OR tax<>0 THEN
      INSERT INTO public.fr_payouts(partner_id,period_start,period_end,kind,amount_cents,vat_cents,gross_cents,vat_bps,tax_snapshot,source_revision)
      VALUES(p.id,d1,d2,CASE WHEN has_paid THEN 'adjustment' ELSE 'regular' END,total,tax,total+tax,rate,tax_info,fingerprint)
      RETURNING * INTO po;
    END IF;
    IF po.id IS NOT NULL AND po.status='draft' THEN
      DELETE FROM public.fr_payout_lines WHERE payout_id=po.id;
      INSERT INTO public.fr_payout_lines(payout_id,locker_id,amount_cents,source_revision)
      WITH wanted AS (
        SELECT locker_id,sum(partner_revenue_cents) AS amount FROM public.fr_earning_rows(d1,d2)
        WHERE partner_id=p.id GROUP BY locker_id
      ), booked AS (
        SELECT l.locker_id,sum(l.amount_cents) AS amount FROM public.fr_payout_lines l JOIN public.fr_payouts b ON b.id=l.payout_id
        WHERE b.partner_id=p.id AND b.period_start=d1 AND b.status='paid' GROUP BY l.locker_id
      )
      SELECT po.id,coalesce(w.locker_id,b.locker_id),coalesce(w.amount,0)-coalesce(b.amount,0),fingerprint
      FROM wanted w FULL JOIN booked b ON b.locker_id=w.locker_id;
    END IF;
    po:=NULL;
  END LOOP;
END $$;

CREATE FUNCTION public.fr_cabinet_command(p_action text,p_args jsonb,p_request_id uuid,p_expected_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid:=public.fr_actor(); admin boolean:=public.fr_is_admin(); cfg public.fr_settings;
  p public.fr_partners; target public.fr_partners; l public.fr_lockers; r public.fr_reservations;
  s public.fr_shares; m public.fr_monthly; po public.fr_payouts; prior public.fr_receipts;
  app public.marketplace_partner_applications; x jsonb; xid uuid; entity uuid;
  email_value text; iban_value text; desired_status text; legacy_action text;
  req_hash bytea; reason text:=''; detail jsonb:='{}'; bps integer; available integer; capacity integer;
  net numeric; vat numeric; amount numeric; extra_total numeric:=0; d1 date; d2 date; data_date date;
  entity_changed boolean; verification_changed boolean;
BEGIN
  IF p_request_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 2000000000
    OR p_action IS NULL OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR pg_column_size(p_args)>32768
  THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid command'; END IF;
  IF p_action NOT IN ('profile.save','reservation.create','reservation.cancel') AND NOT admin THEN
    RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Admin required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fr-ledger-command-v1',0));
  SELECT * INTO cfg FROM public.fr_settings;
  IF NOT admin AND NOT cfg.enabled THEN RAISE EXCEPTION USING ERRCODE='P3007',MESSAGE='Cabinet disabled'; END IF;
  req_hash:=sha256(convert_to(jsonb_build_object('action',p_action,'args',p_args,'revision',p_expected_revision)::text,'UTF8'));
  SELECT * INTO prior FROM public.fr_receipts WHERE request_id=p_request_id;
  IF FOUND THEN
    IF prior.actor_id<>actor OR prior.action<>p_action OR prior.request_hash<>req_hash THEN
      RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Idempotency conflict';
    END IF;
    RETURN jsonb_build_object('replayed',true,'entityId',prior.entity_id,'action',p_action);
  END IF;
  IF (SELECT count(*) FROM public.fr_receipts WHERE actor_id=actor AND created_at>now()-interval '1 minute')>=60 THEN
    RAISE EXCEPTION USING ERRCODE='P3008',MESSAGE='Command rate limit';
  END IF;
  IF admin AND p_action NOT IN ('profile.save','reservation.create','reservation.cancel') THEN
    reason:=public.fr_text(p_args,'reason',1000,3);
  END IF;
  SELECT * INTO p FROM public.fr_partners WHERE auth_user_id=actor;

  CASE p_action
  WHEN 'settings.save' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['enabled','catalogEnabled','holdDays','vatBps','requireApproval','pendingMaxActive','reason']);
    IF cfg.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Settings changed'; END IF;
    UPDATE public.fr_settings SET enabled=public.fr_bool(p_args,'enabled',cfg.enabled),
      catalog_enabled=public.fr_bool(p_args,'catalogEnabled',cfg.catalog_enabled),
      hold_days=public.fr_int(p_args,'holdDays',1,90,cfg.hold_days),vat_bps=public.fr_int(p_args,'vatBps',0,10000,cfg.vat_bps),
      require_approval=public.fr_bool(p_args,'requireApproval',cfg.require_approval),
      pending_max_active=public.fr_int(p_args,'pendingMaxActive',0,20,cfg.pending_max_active),revision=revision+1;
  WHEN 'profile.save' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['fullName','phone','city','partnerType','companyName','companyRegNo','address','vatPayer','vatNo','iban','consent','source']);
    IF NOT public.fr_bool(p_args,'consent') OR public.fr_text(p_args,'source',10) NOT IN ('','tirgus')
      OR public.fr_text(p_args,'partnerType',10,1) NOT IN ('person','company')
      OR public.fr_text(p_args,'phone',40,6) !~ '^\+?[0-9 ()-]+$'
      OR length(regexp_replace(p_args->>'phone','[^0-9]','','g'))<6
    THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Profile consent and valid contact required'; END IF;
    SELECT lower(btrim(email)) INTO email_value FROM auth.users WHERE id=actor;
    IF p.id IS NULL THEN
      SELECT * INTO p FROM public.fr_partners WHERE email=email_value;
      IF p.id IS NOT NULL AND p.auth_user_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Account already linked'; END IF;
      IF p_expected_revision<>0 THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Profile changed'; END IF;
      IF p.id IS NULL THEN
        INSERT INTO public.fr_partners(auth_user_id,email,full_name) VALUES(actor,email_value,public.fr_text(p_args,'fullName',120,1)) RETURNING * INTO p;
      ELSE
        -- Verified email + explicit consent claims the stable partner UUID.
        UPDATE public.fr_partners SET auth_user_id=actor WHERE id=p.id RETURNING * INTO p;
        detail:=jsonb_build_object('claimedExistingIdentity',true);
      END IF;
    ELSIF p.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Profile changed';
    END IF;
    entity_changed:=p.partner_type IS DISTINCT FROM p_args->>'partnerType'
      OR p.company_reg_no IS DISTINCT FROM public.fr_text(p_args,'companyRegNo',40)
      OR (p.partner_type='company' OR p_args->>'partnerType'='company') AND
        p.company_name IS DISTINCT FROM public.fr_text(p_args,'companyName',200)
      OR p.partner_type='person' AND p.full_name IS DISTINCT FROM public.fr_text(p_args,'fullName',120,1);
    verification_changed:=entity_changed OR p.full_name IS DISTINCT FROM public.fr_text(p_args,'fullName',120,1);
    IF entity_changed AND (
      EXISTS(SELECT 1 FROM public.fr_shares WHERE partner_id=p.id)
      OR EXISTS(SELECT 1 FROM public.fr_reservations WHERE partner_id=p.id AND status IN ('contract','invoiced','paid'))
      OR EXISTS(SELECT 1 FROM public.fr_payouts WHERE partner_id=p.id)) THEN
      RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Financial legal identity requires an operator-reviewed legal amendment';
    END IF;
    IF p_args ? 'iban' THEN iban_value:=public.fr_iban(public.fr_text(p_args,'iban',34)); ELSE iban_value:=p.iban; END IF;
    IF p_args->>'partnerType'='company' AND
      (public.fr_text(p_args,'companyName',200)='' OR public.fr_text(p_args,'companyRegNo',40)='' OR public.fr_text(p_args,'address',300)='')
      OR public.fr_bool(p_args,'vatPayer') AND public.fr_text(p_args,'vatNo',40)=''
    THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Company/VAT details required'; END IF;
    SELECT * INTO app FROM public.marketplace_partner_applications WHERE user_id=actor;
    IF app.id IS NULL THEN
      PERFORM public.marketplace_partner_submit(actor,email_value,jsonb_build_object(
        'contactName',public.fr_text(p_args,'fullName',120,1),'phone',public.fr_text(p_args,'phone',40,6),
        'city',public.fr_text(p_args,'city',120,1),'interest','existing-point','company',public.fr_text(p_args,'companyName',200),
        'message','','consentVersion','franchise-contact-v1','source',nullif(public.fr_text(p_args,'source',10),'')
      ),p_request_id,0);
    END IF;
    UPDATE public.fr_partners SET email=email_value,full_name=public.fr_text(p_args,'fullName',120,1),
      phone=public.fr_text(p_args,'phone',40,6),city=public.fr_text(p_args,'city',120,1),
      partner_type=p_args->>'partnerType',company_name=public.fr_text(p_args,'companyName',200),
      company_reg_no=public.fr_text(p_args,'companyRegNo',40),address=public.fr_text(p_args,'address',300),
      vat_payer=public.fr_bool(p_args,'vatPayer'),vat_no=public.fr_text(p_args,'vatNo',40),
      id_verified=CASE WHEN verification_changed THEN false ELSE id_verified END,
      id_method=CASE WHEN verification_changed THEN '' ELSE id_method END,
      nda_signed_on=CASE WHEN verification_changed THEN NULL ELSE nda_signed_on END,
      bank_revision=bank_revision+CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN 1 ELSE 0 END,
      bank_verified_revision=CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN NULL ELSE bank_verified_revision END,
      bank_changed_at=CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN now() ELSE bank_changed_at END,
      iban=iban_value,status=public.fr_native_status(actor),consented_at=now(),revision=revision+1 WHERE id=p.id;
    entity:=p.id;
    detail:=detail||jsonb_build_object('identityRecheckRequired',verification_changed,'bankChanged',p.iban IS DISTINCT FROM iban_value OR entity_changed);
  WHEN 'partner.add' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['email','fullName','phone','partnerType','companyName','companyRegNo','reason']);
    IF p_expected_revision<>0 THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Create revision must be zero'; END IF;
    email_value:=lower(public.fr_text(p_args,'email',254,3));
    IF email_value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR public.fr_text(p_args,'partnerType',10,1) NOT IN ('person','company')
    THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid offline partner'; END IF;
    INSERT INTO public.fr_partners(email,full_name,phone,partner_type,company_name,company_reg_no)
    VALUES(email_value,public.fr_text(p_args,'fullName',120,1),public.fr_text(p_args,'phone',40),
      p_args->>'partnerType',public.fr_text(p_args,'companyName',200),public.fr_text(p_args,'companyRegNo',40)) RETURNING id INTO entity;
  WHEN 'partner.review','partner.bank.verify' THEN
    IF p_action='partner.review' THEN
      PERFORM public.fr_assert_keys(p_args,ARRAY['id','status','idVerified','idMethod','ndaSignedOn','reason',
        'email','fullName','phone','city','partnerType','companyName','companyRegNo','address','vatPayer','vatNo','iban']);
    ELSE PERFORM public.fr_assert_keys(p_args,ARRAY['id','bankRevision','reason']); END IF;
    entity:=public.fr_uuid(p_args,'id');
    SELECT * INTO target FROM public.fr_partners WHERE id=entity;
    IF target.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Partner not found'; END IF;
    IF target.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Partner changed'; END IF;
    IF p_action='partner.bank.verify' THEN
      IF target.iban IS NULL OR public.fr_int(p_args,'bankRevision',1,2000000000) IS DISTINCT FROM target.bank_revision THEN
        RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Bank details changed';
      END IF;
      UPDATE public.fr_partners SET bank_verified_revision=bank_revision,revision=revision+1 WHERE id=entity;
      detail:=jsonb_build_object('bankRevision',target.bank_revision);
    ELSE
      desired_status:=public.fr_text(p_args,'status',20,1);
      x:=jsonb_build_object(
        'email',CASE WHEN p_args ? 'email' THEN lower(public.fr_text(p_args,'email',254,3)) ELSE target.email END,
        'fullName',CASE WHEN p_args ? 'fullName' THEN public.fr_text(p_args,'fullName',120,1) ELSE target.full_name END,
        'phone',CASE WHEN p_args ? 'phone' THEN public.fr_text(p_args,'phone',40) ELSE target.phone END,
        'city',CASE WHEN p_args ? 'city' THEN public.fr_text(p_args,'city',120) ELSE target.city END,
        'partnerType',CASE WHEN p_args ? 'partnerType' THEN public.fr_text(p_args,'partnerType',10,1) ELSE target.partner_type END,
        'companyName',CASE WHEN p_args ? 'companyName' THEN public.fr_text(p_args,'companyName',200) ELSE target.company_name END,
        'companyRegNo',CASE WHEN p_args ? 'companyRegNo' THEN public.fr_text(p_args,'companyRegNo',40) ELSE target.company_reg_no END,
        'address',CASE WHEN p_args ? 'address' THEN public.fr_text(p_args,'address',300) ELSE target.address END,
        'vatPayer',public.fr_bool(p_args,'vatPayer',target.vat_payer),
        'vatNo',CASE WHEN p_args ? 'vatNo' THEN public.fr_text(p_args,'vatNo',40) ELSE target.vat_no END);
      IF x->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        OR x->>'partnerType' NOT IN ('person','company')
        OR x->>'phone'<>'' AND (x->>'phone' !~ '^\+?[0-9 ()-]+$'
          OR length(regexp_replace(x->>'phone','[^0-9]','','g'))<6) THEN
        RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid partner contact/legal details';
      END IF;
      IF target.auth_user_id IS NOT NULL AND x->>'email' IS DISTINCT FROM target.email THEN
        RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Linked account email must be changed through verified account flow';
      END IF;
      entity_changed:=target.partner_type IS DISTINCT FROM x->>'partnerType'
        OR target.company_reg_no IS DISTINCT FROM x->>'companyRegNo'
        OR (target.partner_type='company' OR x->>'partnerType'='company') AND target.company_name IS DISTINCT FROM x->>'companyName'
        OR target.partner_type='person' AND target.full_name IS DISTINCT FROM x->>'fullName';
      IF entity_changed AND (
        EXISTS(SELECT 1 FROM public.fr_shares WHERE partner_id=entity)
        OR EXISTS(SELECT 1 FROM public.fr_reservations WHERE partner_id=entity AND status IN ('contract','invoiced','paid'))
        OR EXISTS(SELECT 1 FROM public.fr_payouts WHERE partner_id=entity)) THEN
        RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Bound legal identity requires a reviewed legal amendment';
      END IF;
      iban_value:=CASE WHEN public.fr_text(p_args,'iban',34)<>'' THEN public.fr_iban(p_args->>'iban') ELSE target.iban END;
      IF desired_status NOT IN ('pending','approved','rejected','suspended')
        OR public.fr_bool(p_args,'idVerified') AND public.fr_text(p_args,'idMethod',200)=''
        OR public.fr_date(p_args,'ndaSignedOn',false)>current_date
      THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid verification'; END IF;
      IF desired_status='approved' AND public.fr_bool(p_args,'idVerified') AND public.fr_date(p_args,'ndaSignedOn',false) IS NOT NULL
        AND (x->>'partnerType'='company' AND (x->>'companyName'='' OR x->>'companyRegNo'='' OR x->>'address'='')
          OR (x->>'vatPayer')::boolean AND x->>'vatNo'='') THEN
        RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Complete legal and VAT details required for financial access';
      END IF;
      IF target.auth_user_id IS NOT NULL AND target.status<>desired_status THEN
        SELECT * INTO app FROM public.marketplace_partner_applications WHERE user_id=target.auth_user_id;
        legacy_action:=CASE WHEN desired_status='approved' AND target.status='pending' THEN 'approve'
          WHEN desired_status='approved' AND target.status='suspended' THEN 'resume'
          WHEN desired_status='rejected' AND target.status='pending' THEN 'reject'
          WHEN desired_status='suspended' AND target.status='approved' THEN 'suspend' ELSE NULL END;
        IF app.id IS NULL OR legacy_action IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Use native application resubmission'; END IF;
        PERFORM public.marketplace_partner_review(actor,app.id,legacy_action,app.revision,
          CASE legacy_action WHEN 'approve' THEN 'Partnera pieteikums apstiprināts.'
            WHEN 'reject' THEN 'Pieteikums noraidīts. Par turpmāko sazinieties ar IziPizi.'
            WHEN 'suspend' THEN 'Partnera piekļuve apturēta. Sazinieties ar IziPizi.'
            ELSE 'Partnera piekļuve atjaunota.' END,p_request_id);
      END IF;
      UPDATE public.fr_partners SET status=desired_status,id_verified=public.fr_bool(p_args,'idVerified'),
        id_method=public.fr_text(p_args,'idMethod',200),nda_signed_on=public.fr_date(p_args,'ndaSignedOn',false),
        email=x->>'email',full_name=x->>'fullName',phone=x->>'phone',city=x->>'city',partner_type=x->>'partnerType',
        company_name=x->>'companyName',company_reg_no=x->>'companyRegNo',address=x->>'address',
        vat_payer=(x->>'vatPayer')::boolean,vat_no=x->>'vatNo',
        bank_revision=bank_revision+CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN 1 ELSE 0 END,
        bank_verified_revision=CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN NULL ELSE bank_verified_revision END,
        bank_changed_at=CASE WHEN iban IS DISTINCT FROM iban_value OR entity_changed THEN now() ELSE bank_changed_at END,
        iban=iban_value,
        revision=revision+1 WHERE id=entity;
      detail:=jsonb_build_object('beforeStatus',target.status,'afterStatus',desired_status,'idVerified',public.fr_bool(p_args,'idVerified'),
        'profileEdited',p_args ?| ARRAY['email','fullName','phone','city','partnerType','companyName','companyRegNo','address','vatPayer','vatNo'],
        'emailChanged',target.email IS DISTINCT FROM x->>'email','bankChanged',target.iban IS DISTINCT FROM iban_value OR entity_changed);
    END IF;
  WHEN 'locker.save' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['id','name','city','address','externalId','description','status','active','forSale',
      'openingBalanceVerified','shareTotalBps','pricePerPercentCents','minShareBps','compartments','palletPlaces','palletPriceCents',
      'planDailyParcels','maxDailyParcels','averageParcelCents','planPallets','planOtherCents','photoPath','extras','reason']);
    entity:=public.fr_uuid(p_args,'id',false);
    IF entity IS NOT NULL THEN
      SELECT * INTO l FROM public.fr_lockers WHERE id=entity;
      IF l.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Locker not found'; END IF;
    END IF;
    IF coalesce(l.revision,0)<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Locker changed'; END IF;
    detail:=jsonb_build_object('before',CASE WHEN l.id IS NOT NULL THEN public.fr_locker_json(l,true,true) END,
      'extrasBefore',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'places',e.places,'priceCents',e.price_cents::text,'active',e.active) ORDER BY e.id)
        FROM public.fr_extras e WHERE e.locker_id=entity),'[]'::jsonb));
    bps:=public.fr_int(p_args,'shareTotalBps',1,10000);
    IF bps IS NULL OR public.fr_int(p_args,'minShareBps',1,10000) IS NULL
      OR public.fr_money(p_args,'pricePerPercentCents')<=0 OR p_args->>'status' NOT IN ('planned','operating','closed')
      OR bps<public.fr_capacity_used(entity,'1900-01-01','2100-12-31')
    THEN RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Invalid capacity or pricing'; END IF;
    IF entity IS NULL THEN
      INSERT INTO public.fr_lockers(name,share_total_bps,price_per_percent_cents)
      VALUES(public.fr_text(p_args,'name',200,1),bps,public.fr_money(p_args,'pricePerPercentCents')) RETURNING id INTO entity;
    END IF;
    UPDATE public.fr_lockers SET name=public.fr_text(p_args,'name',200,1),city=public.fr_text(p_args,'city',120),
      address=public.fr_text(p_args,'address',300),external_id=public.fr_text(p_args,'externalId',100),
      description=public.fr_text(p_args,'description',2000),status=public.fr_text(p_args,'status',20,1),
      active=public.fr_bool(p_args,'active'),for_sale=public.fr_bool(p_args,'forSale'),
      opening_balance_verified=public.fr_bool(p_args,'openingBalanceVerified'),
      share_total_bps=bps,price_per_percent_cents=public.fr_money(p_args,'pricePerPercentCents'),
      min_share_bps=public.fr_int(p_args,'minShareBps',1,10000),compartments=public.fr_int(p_args,'compartments',0,10000,0),
      pallet_places=public.fr_int(p_args,'palletPlaces',0,10000,0),pallet_price_cents=public.fr_money(p_args,'palletPriceCents'),
      plan_daily_parcels=public.fr_int(p_args,'planDailyParcels',0,100000),max_daily_parcels=public.fr_int(p_args,'maxDailyParcels',0,100000),
      average_parcel_cents=CASE WHEN p_args ? 'averageParcelCents' THEN public.fr_money(p_args,'averageParcelCents') ELSE NULL END,
      plan_pallets=public.fr_int(p_args,'planPallets',0,10000),
      plan_other_cents=CASE WHEN p_args ? 'planOtherCents' THEN public.fr_money(p_args,'planOtherCents') ELSE NULL END,
      photo_path=nullif(public.fr_text(p_args,'photoPath',100),''),revision=revision+1 WHERE id=entity;
    IF p_args ? 'extras' THEN
      IF jsonb_typeof(p_args->'extras') IS DISTINCT FROM 'array' OR jsonb_array_length(p_args->'extras')>20 THEN
        RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid extras';
      END IF;
      IF EXISTS(SELECT 1 FROM public.fr_extras e WHERE e.locker_id=entity
        AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_args->'extras') j WHERE j->>'id'=e.id::text)) THEN
        RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Retain historical extras as inactive';
      END IF;
      IF (SELECT count(*) FROM jsonb_array_elements(p_args->'extras') j WHERE j ? 'id')<>
        (SELECT count(DISTINCT j->>'id') FROM jsonb_array_elements(p_args->'extras') j WHERE j ? 'id') THEN
        RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Duplicate extra ids';
      END IF;
      FOR x IN SELECT value FROM jsonb_array_elements(p_args->'extras') LOOP
        PERFORM public.fr_assert_keys(x,ARRAY['id','kind','places','priceCents','active']);
        xid:=public.fr_uuid(x,'id',false);
        IF xid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.fr_extras WHERE id=xid AND locker_id=entity) THEN
          RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Extra does not belong to locker';
        END IF;
        IF xid IS NULL THEN
          INSERT INTO public.fr_extras(locker_id,kind,places,price_cents,active)
          VALUES(entity,public.fr_text(x,'kind',100,1),public.fr_int(x,'places',0,10000,0),public.fr_money(x,'priceCents'),public.fr_bool(x,'active',true));
        ELSE
          UPDATE public.fr_extras SET kind=public.fr_text(x,'kind',100,1),places=public.fr_int(x,'places',0,10000,0),
            price_cents=public.fr_money(x,'priceCents'),active=public.fr_bool(x,'active',true) WHERE id=xid;
        END IF;
      END LOOP;
    END IF;
    SELECT * INTO l FROM public.fr_lockers WHERE id=entity;
    detail:=detail||jsonb_build_object('after',public.fr_locker_json(l,true,true),
      'extrasAfter',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'places',e.places,'priceCents',e.price_cents::text,'active',e.active) ORDER BY e.id)
        FROM public.fr_extras e WHERE e.locker_id=entity),'[]'::jsonb));
  WHEN 'reservation.create' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['lockerId','shareBps','note']);
    IF p_expected_revision<>0 THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Create revision must be zero'; END IF;
    IF p.id IS NULL OR p.status NOT IN ('pending','approved') OR public.fr_native_status(actor) NOT IN ('pending','approved')
      OR cfg.require_approval AND NOT public.fr_can_financial(p)
    THEN RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Reservation access denied'; END IF;
    IF p.status='pending' AND (SELECT count(*) FROM public.fr_reservations WHERE partner_id=p.id
      AND status IN ('reserved','contract','invoiced') AND (expires_at>now() OR received_cents>0))>=cfg.pending_max_active THEN
      RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Pending reservation limit';
    END IF;
    SELECT * INTO l FROM public.fr_lockers WHERE id=public.fr_uuid(p_args,'lockerId') FOR UPDATE;
    IF l.id IS NULL OR NOT cfg.catalog_enabled OR NOT l.active OR NOT l.for_sale OR NOT l.opening_balance_verified OR l.status='closed' THEN
      RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Offer unavailable';
    END IF;
    bps:=public.fr_int(p_args,'shareBps',1,10000);
    available:=l.share_total_bps-public.fr_capacity_used(l.id);
    IF bps IS NULL OR bps>available OR bps<>available AND (bps<l.min_share_bps OR bps%l.min_share_bps<>0) THEN
      RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Unavailable share or invalid increment';
    END IF;
    net:=round(l.price_per_percent_cents*bps/100,0); vat:=round(net*cfg.vat_bps/10000,0);
    INSERT INTO public.fr_reservations(partner_id,locker_id,share_bps,price_per_percent_cents,net_cents,vat_bps,vat_cents,gross_cents,expires_at,note)
    VALUES(p.id,l.id,bps,l.price_per_percent_cents,net,cfg.vat_bps,vat,net+vat,now()+make_interval(days=>cfg.hold_days),public.fr_text(p_args,'note',1000))
    RETURNING id INTO entity;
    detail:=jsonb_build_object('shareBps',bps,'netCents',net::text,'vatCents',vat::text);
  WHEN 'share.add' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['partnerId','lockerId','shareBps','investmentCents','startOn','endOn','contractNo','reason']);
    IF NOT(p_args ? 'investmentCents') THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Explicit investment required'; END IF;
    IF p_expected_revision<>0 THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Create revision must be zero'; END IF;
    SELECT * INTO target FROM public.fr_partners WHERE id=public.fr_uuid(p_args,'partnerId');
    SELECT * INTO l FROM public.fr_lockers WHERE id=public.fr_uuid(p_args,'lockerId') FOR UPDATE;
    IF target.id IS NULL OR l.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Partner/locker not found'; END IF;
    d1:=public.fr_date(p_args,'startOn'); d2:=public.fr_date(p_args,'endOn'); bps:=public.fr_int(p_args,'shareBps',1,10000);
    IF d2<d1 OR bps IS NULL OR public.fr_capacity_used(l.id,d1,d2)+bps>l.share_total_bps THEN
      RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Share exceeds reconciled capacity';
    END IF;
    INSERT INTO public.fr_shares(partner_id,locker_id,share_bps,investment_cents,start_on,end_on,contract_no)
    VALUES(target.id,l.id,bps,public.fr_money(p_args,'investmentCents'),d1,d2,public.fr_text(p_args,'contractNo',100,1)) RETURNING id INTO entity;
  WHEN 'share.end' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['id','endOn','reason']); entity:=public.fr_uuid(p_args,'id');
    SELECT * INTO s FROM public.fr_shares WHERE id=entity;
    IF s.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Share not found'; END IF;
    IF s.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Share changed'; END IF;
    d2:=public.fr_date(p_args,'endOn');
    IF d2<s.start_on OR d2>s.end_on THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid termination date'; END IF;
    UPDATE public.fr_shares SET end_on=d2,status='ended',revision=revision+1 WHERE id=entity;
    detail:=jsonb_build_object('beforeEndOn',s.end_on,'afterEndOn',d2,'beforeStatus',s.status);
  WHEN 'monthly.save' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['lockerId','month','complete','dataUntil','parcels','parcelRevenueCents','palletsRented','palletPriceCents','otherRevenueCents','extraRows','note','reason']);
    IF NOT(p_args ?& ARRAY['parcels','parcelRevenueCents']) THEN
      RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Explicit monthly parcel count and revenue required';
    END IF;
    IF public.fr_bool(p_args,'complete') AND NOT(p_args ?& ARRAY['palletsRented','palletPriceCents','otherRevenueCents','extraRows']) THEN
      RAISE EXCEPTION USING ERRCODE='P3006',MESSAGE='Explicit components, including zero, required for a complete month';
    END IF;
    SELECT * INTO l FROM public.fr_lockers WHERE id=public.fr_uuid(p_args,'lockerId');
    IF l.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Locker not found'; END IF;
    IF public.fr_text(p_args,'month',7,7) !~ '^[0-9]{4}-[0-9]{2}$' THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid month'; END IF;
    d1:=public.fr_date(jsonb_build_object('month',p_args->>'month'||'-01'),'month');
    data_date:=public.fr_date(p_args,'dataUntil');
    IF data_date>current_date OR data_date<d1 OR data_date>=(d1+interval '1 month')::date
      OR public.fr_bool(p_args,'complete') AND data_date<>(d1+interval '1 month - 1 day')::date THEN
      RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid reporting cutoff';
    END IF;
    SELECT * INTO m FROM public.fr_monthly WHERE locker_id=l.id AND month=d1;
    IF coalesce(m.revision,0)<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Month changed'; END IF;
    IF m.id IS NULL THEN
      INSERT INTO public.fr_monthly(locker_id,month,data_until,parcels,parcel_revenue_cents,pallet_capacity)
      VALUES(l.id,d1,data_date,0,0,l.pallet_places) RETURNING * INTO m;
    END IF;
    IF jsonb_typeof(p_args->'extraRows') IS DISTINCT FROM 'array' OR jsonb_array_length(p_args->'extraRows')>20
      OR (SELECT count(*) FROM jsonb_array_elements(p_args->'extraRows'))<>
        (SELECT count(DISTINCT value->>'extraId') FROM jsonb_array_elements(p_args->'extraRows'))
    THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid monthly extras'; END IF;
    IF EXISTS(SELECT 1 FROM public.fr_extras e WHERE e.locker_id=l.id AND (e.active OR EXISTS(
      SELECT 1 FROM public.fr_monthly_extras old WHERE old.monthly_id=m.id AND old.extra_id=e.id))
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_args->'extraRows') j WHERE j->>'extraId'=e.id::text)) THEN
      RAISE EXCEPTION USING ERRCODE='P3006',MESSAGE='Explicit zero or data required for each active/historical extra';
    END IF;
    FOR x IN SELECT value FROM jsonb_array_elements(p_args->'extraRows') LOOP
      PERFORM public.fr_assert_keys(x,ARRAY['extraId','rented','priceCents']); xid:=public.fr_uuid(x,'extraId');
      IF NOT(x ?& ARRAY['rented','priceCents']) THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Explicit monthly extra values required'; END IF;
      SELECT coalesce(old.capacity,e.places) INTO capacity FROM public.fr_extras e
        LEFT JOIN public.fr_monthly_extras old ON old.extra_id=e.id AND old.monthly_id=m.id
        WHERE e.id=xid AND e.locker_id=l.id;
      IF capacity IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Extra does not belong to locker'; END IF;
      INSERT INTO public.fr_monthly_extras(monthly_id,locker_id,extra_id,rented,price_cents,capacity)
      VALUES(m.id,l.id,xid,public.fr_int(x,'rented',0,capacity,0),public.fr_money(x,'priceCents'),capacity)
      ON CONFLICT(monthly_id,extra_id) DO UPDATE SET rented=EXCLUDED.rented,price_cents=EXCLUDED.price_cents;
      extra_total:=extra_total+public.fr_int(x,'rented',0,capacity,0)*public.fr_money(x,'priceCents');
    END LOOP;
    UPDATE public.fr_monthly SET complete=public.fr_bool(p_args,'complete'),data_until=data_date,
      parcels=public.fr_int(p_args,'parcels',0,10000000,0),parcel_revenue_cents=public.fr_money(p_args,'parcelRevenueCents'),
      pallets_rented=public.fr_int(p_args,'palletsRented',0,m.pallet_capacity,0),pallet_price_cents=public.fr_money(p_args,'palletPriceCents'),
      other_revenue_cents=public.fr_money(p_args,'otherRevenueCents',true),extras_revenue_cents=extra_total,
      note=public.fr_text(p_args,'note',1000),revision=revision+1 WHERE id=m.id;
    SELECT * INTO m FROM public.fr_monthly WHERE id=m.id;
    INSERT INTO public.fr_monthly_versions(monthly_id,revision,snapshot,actor_id,request_id)
      VALUES(m.id,m.revision,public.fr_month_json(m),actor,p_request_id);
    entity:=m.id;
    detail:=jsonb_build_object('month',m.month,'revision',m.revision,'totalRevenueCents',m.total_revenue_cents::text,'complete',m.complete);
  WHEN 'reservation.cancel','reservation.contract','reservation.invoice','reservation.payment','reservation.extend','reservation.cancel.admin' THEN
    IF p_action IN ('reservation.cancel') THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id']);
    ELSIF p_action='reservation.cancel.admin' THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id','reason']);
    ELSIF p_action='reservation.contract' THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id','contractNo','contractOn','startOn','endOn','reason']);
    ELSIF p_action='reservation.invoice' THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id','invoiceNo','invoiceOn','dueOn','reason']);
    ELSIF p_action='reservation.payment' THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id','amountCents','paidOn','reference','reason']);
    ELSE PERFORM public.fr_assert_keys(p_args,ARRAY['id','days','reason']); END IF;
    entity:=public.fr_uuid(p_args,'id'); SELECT * INTO r FROM public.fr_reservations WHERE id=entity;
    IF r.id IS NULL OR p_action='reservation.cancel' AND r.partner_id IS DISTINCT FROM p.id THEN
      RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Reservation not found';
    END IF;
    IF r.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Reservation changed'; END IF;
    IF r.status IN ('paid','cancelled') THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Final reservation'; END IF;
    SELECT * INTO l FROM public.fr_lockers WHERE id=r.locker_id FOR UPDATE;
    SELECT * INTO target FROM public.fr_partners WHERE id=r.partner_id;
    IF p_action IN ('reservation.cancel','reservation.cancel.admin') THEN
      IF r.received_cents<>0 OR p_action='reservation.cancel' AND
        (r.status<>'reserved' OR target.status NOT IN ('pending','approved')) THEN
        RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Received payment or binding documents require admin resolution';
      END IF;
      UPDATE public.fr_reservations SET status='cancelled',cancel_reason=reason,revision=revision+1 WHERE id=entity;
    ELSE
      IF NOT public.fr_can_financial(target) THEN RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Verified approved partner and NDA required'; END IF;
      IF p_action='reservation.extend' THEN
        IF public.fr_capacity_used(l.id,coalesce(r.start_on,current_date),coalesce(r.end_on,'2100-12-31'),r.id)+r.share_bps>l.share_total_bps THEN
          RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Cannot renew expired capacity';
        END IF;
        UPDATE public.fr_reservations SET expires_at=greatest(now(),expires_at)+make_interval(days=>public.fr_int(p_args,'days',1,90)),
          revision=revision+1 WHERE id=entity;
      ELSE
        IF r.expires_at<=now() AND r.received_cents=0 THEN RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Reservation expired'; END IF;
        IF p_action='reservation.contract' THEN
          IF r.status<>'reserved' THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Contract already registered'; END IF;
          d1:=public.fr_date(p_args,'startOn'); d2:=public.fr_date(p_args,'endOn');
          IF d2<d1 OR public.fr_date(p_args,'contractOn')>current_date
            OR public.fr_capacity_used(l.id,d1,d2,r.id)+r.share_bps>l.share_total_bps THEN
            RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Invalid contract dates or capacity';
          END IF;
          UPDATE public.fr_reservations SET status='contract',contract_no=public.fr_text(p_args,'contractNo',100,1),
            contract_on=public.fr_date(p_args,'contractOn'),start_on=d1,end_on=d2,revision=revision+1 WHERE id=entity;
        ELSIF p_action='reservation.invoice' THEN
          IF r.status<>'contract' OR public.fr_date(p_args,'invoiceOn')>current_date OR public.fr_date(p_args,'dueOn')<public.fr_date(p_args,'invoiceOn') THEN
            RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Contract or valid external invoice required';
          END IF;
          UPDATE public.fr_reservations SET status='invoiced',invoice_no=public.fr_text(p_args,'invoiceNo',100,1),
            invoice_on=public.fr_date(p_args,'invoiceOn'),due_on=public.fr_date(p_args,'dueOn'),revision=revision+1 WHERE id=entity;
        ELSE
          amount:=public.fr_money(p_args,'amountCents',true);
          IF r.status<>'invoiced' OR amount=0 OR r.received_cents+amount NOT BETWEEN 0 AND r.gross_cents
            OR public.fr_date(p_args,'paidOn')>current_date THEN
            RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid payment or correction';
          END IF;
          INSERT INTO public.fr_payments(reservation_id,amount_cents,paid_on,reference,request_id)
          VALUES(r.id,amount,public.fr_date(p_args,'paidOn'),public.fr_text(p_args,'reference',200,1),p_request_id);
          UPDATE public.fr_reservations SET received_cents=received_cents+amount,revision=revision+1 WHERE id=r.id RETURNING * INTO r;
          IF r.received_cents=r.gross_cents THEN
            IF public.fr_capacity_used(l.id,r.start_on,r.end_on,r.id)+r.share_bps>l.share_total_bps THEN
              RAISE EXCEPTION USING ERRCODE='P3005',MESSAGE='Paid conversion exceeds capacity';
            END IF;
            INSERT INTO public.fr_shares(partner_id,locker_id,share_bps,investment_cents,start_on,end_on,contract_no,reservation_id)
            VALUES(r.partner_id,r.locker_id,r.share_bps,r.net_cents,r.start_on,r.end_on,r.contract_no,r.id);
            UPDATE public.fr_reservations SET status='paid',paid_on=public.fr_date(p_args,'paidOn') WHERE id=r.id;
          END IF;
          detail:=jsonb_build_object('amountCents',amount::text,'receivedCents',r.received_cents::text,'fullyPaid',r.received_cents=r.gross_cents);
        END IF;
      END IF;
    END IF;
  WHEN 'payout.generate' THEN
    PERFORM public.fr_assert_keys(p_args,ARRAY['year','half','reason']);
    IF p_expected_revision<>0 OR public.fr_int(p_args,'year',2020,2100) IS NULL OR public.fr_int(p_args,'half',1,2) IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid settlement period';
    END IF;
    d1:=make_date(public.fr_int(p_args,'year',2020,2100),CASE WHEN public.fr_int(p_args,'half',1,2)=1 THEN 1 ELSE 7 END,1);
    d2:=(d1+interval '6 months - 1 day')::date;
    PERFORM public.fr_generate_payouts(d1,d2);
    detail:=jsonb_build_object('periodStart',d1,'periodEnd',d2);
  WHEN 'payout.approve','payout.paid' THEN
    IF p_action='payout.approve' THEN PERFORM public.fr_assert_keys(p_args,ARRAY['id','reason']);
    ELSE PERFORM public.fr_assert_keys(p_args,ARRAY['id','paidOn','reference','partnerInvoiceNo','reason']); END IF;
    entity:=public.fr_uuid(p_args,'id'); SELECT * INTO po FROM public.fr_payouts WHERE id=entity;
    IF po.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3004',MESSAGE='Payout not found'; END IF;
    IF po.status='paid' OR po.revision<>p_expected_revision THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Payout changed or paid'; END IF;
    IF NOT public.fr_period_complete(po.period_start,po.period_end,po.partner_id) THEN
      RAISE EXCEPTION USING ERRCODE='P3006',MESSAGE='Period missing complete data';
    END IF;
    SELECT * INTO target FROM public.fr_partners WHERE id=po.partner_id;
    IF NOT public.fr_can_financial(target) OR target.iban IS NULL OR target.bank_verified_revision IS DISTINCT FROM target.bank_revision THEN
      RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Verified partner and current bank required';
    END IF;
    SELECT encode(sha256(convert_to(coalesce(string_agg(source_revision||':'||partner_revenue_cents::text,';' ORDER BY locker_id,month),''),'UTF8')),'hex')
      INTO desired_status FROM public.fr_earning_rows(po.period_start,po.period_end) WHERE partner_id=po.partner_id;
    IF po.source_revision<>desired_status THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Source changed; regenerate and approve'; END IF;
    IF p_action='payout.approve' THEN
      UPDATE public.fr_payouts SET status='approved',bank_revision=target.bank_revision,
        recipient_snapshot=jsonb_build_object('fullName',target.full_name,'companyName',target.company_name,
          'companyRegNo',target.company_reg_no,'address',target.address,'vatPayer',target.vat_payer,
      'vatNo',target.vat_no,'iban',target.iban),
        vat_bps=CASE WHEN po.kind='regular' THEN CASE WHEN target.vat_payer THEN cfg.vat_bps ELSE 0 END ELSE po.vat_bps END,
        vat_cents=CASE WHEN po.kind='regular' THEN round(po.amount_cents*CASE WHEN target.vat_payer THEN cfg.vat_bps ELSE 0 END/10000,0) ELSE po.vat_cents END,
        gross_cents=po.amount_cents+CASE WHEN po.kind='regular' THEN round(po.amount_cents*CASE WHEN target.vat_payer THEN cfg.vat_bps ELSE 0 END/10000,0) ELSE po.vat_cents END,
        tax_snapshot=CASE WHEN po.kind='regular' THEN jsonb_build_object('vatPayer',target.vat_payer,'vatNo',target.vat_no,'companyRegNo',target.company_reg_no) ELSE po.tax_snapshot END,
        revision=revision+1 WHERE id=entity;
    ELSE
      IF po.status<>'approved' OR po.bank_revision IS DISTINCT FROM target.bank_revision OR
        po.recipient_snapshot IS DISTINCT FROM jsonb_build_object('fullName',target.full_name,'companyName',target.company_name,
          'companyRegNo',target.company_reg_no,'address',target.address,'vatPayer',target.vat_payer,'vatNo',target.vat_no,'iban',target.iban)
        OR public.fr_date(p_args,'paidOn')>current_date OR public.fr_date(p_args,'paidOn')<=po.period_end
        OR (po.tax_snapshot->>'vatPayer')::boolean AND public.fr_text(p_args,'partnerInvoiceNo',100)=''
      THEN RAISE EXCEPTION USING ERRCODE='P3002',MESSAGE='Approval/recipient changed or payment reference invalid'; END IF;
      UPDATE public.fr_payouts SET status='paid',paid_on=public.fr_date(p_args,'paidOn'),
        reference=public.fr_text(p_args,'reference',200,1),partner_invoice_no=public.fr_text(p_args,'partnerInvoiceNo',100),
        revision=revision+1 WHERE id=entity;
    END IF;
  ELSE RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Unknown command';
  END CASE;
  INSERT INTO public.fr_receipts(request_id,actor_id,action,request_hash,entity_id) VALUES(p_request_id,actor,p_action,req_hash,entity);
  IF p_action IN ('reservation.create','reservation.invoice','reservation.payment') THEN
    INSERT INTO public.fr_notification_outbox(request_id,partner_id,event,entity_id)
      SELECT p_request_id,partner_id,p_action,id FROM public.fr_reservations WHERE id=entity;
  ELSIF p_action='payout.paid' THEN
    INSERT INTO public.fr_notification_outbox(request_id,partner_id,event,entity_id)
      SELECT p_request_id,partner_id,p_action,id FROM public.fr_payouts WHERE id=entity;
  END IF;
  INSERT INTO public.fr_audit(actor_id,action,entity_id,detail)
    VALUES(actor,p_action,entity,detail||jsonb_build_object('requestId',p_request_id,'expectedRevision',p_expected_revision,'reason',reason));
  RETURN jsonb_build_object('replayed',false,'entityId',entity,'action',p_action);
END $$;

CREATE FUNCTION public.fr_profile_json(p public.fr_partners,reveal_bank boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',p.id,'revision',p.revision,'fullName',p.full_name,'email',p.email,
    'phone',p.phone,'city',p.city,'partnerType',p.partner_type,'companyName',p.company_name,'companyRegNo',p.company_reg_no,
    'address',p.address,'vatPayer',p.vat_payer,'vatNo',p.vat_no,'status',p.status,'idVerified',p.id_verified,
    'idMethod',p.id_method,'ndaSignedOn',p.nda_signed_on,'iban',CASE WHEN reveal_bank THEN p.iban END,
    'maskedIban',CASE WHEN p.iban IS NOT NULL THEN left(p.iban,4)||' … '||right(p.iban,4) END,'ibanRedacted',NOT reveal_bank AND p.iban IS NOT NULL,
    'bankRevision',p.bank_revision,'bankVerifiedRevision',p.bank_verified_revision,'bankChangedAt',p.bank_changed_at,
    'applicationId',(SELECT id FROM public.marketplace_partner_applications WHERE user_id=p.auth_user_id),
    'applicationRevision',(SELECT revision FROM public.marketplace_partner_applications WHERE user_id=p.auth_user_id));
$$;
CREATE FUNCTION public.fr_locker_json(l public.fr_lockers,admin boolean,with_max boolean DEFAULT false,published_offer boolean DEFAULT true) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',l.id,'revision',l.revision,'name',l.name,'city',l.city,'address',l.address,
    'description',l.description,'externalId',l.external_id,'status',l.status,'active',l.active,'forSale',l.for_sale,
    'openingBalanceVerified',l.opening_balance_verified,'shareTotalBps',l.share_total_bps,
    'availableBps',CASE WHEN l.opening_balance_verified THEN greatest(0,l.share_total_bps-public.fr_capacity_used(l.id)) END,
    'pricePerPercentCents',l.price_per_percent_cents::text,'minShareBps',l.min_share_bps,'compartments',l.compartments,
    'palletPlaces',l.pallet_places,'palletPriceCents',l.pallet_price_cents::text,'photoPath',l.photo_path)
    ||CASE WHEN admin THEN jsonb_build_object('planDailyParcels',l.plan_daily_parcels,'maxDailyParcels',l.max_daily_parcels,
      'averageParcelCents',l.average_parcel_cents::text,'planPallets',l.plan_pallets,'planOtherCents',l.plan_other_cents::text) ELSE '{}'::jsonb END
    ||CASE WHEN with_max THEN jsonb_build_object('maxMonthlyCents',CASE WHEN l.max_daily_parcels IS NOT NULL AND l.average_parcel_cents IS NOT NULL THEN
      round(l.max_daily_parcels*30.4*l.average_parcel_cents+l.pallet_places*l.pallet_price_cents+
        coalesce((SELECT sum(e.places*e.price_cents) FROM public.fr_extras e WHERE e.locker_id=l.id AND e.active),0),0)::text END) ELSE '{}'::jsonb END
    ||CASE WHEN admin OR published_offer THEN '{}'::jsonb ELSE jsonb_build_object(
      'forSale',false,'openingBalanceVerified',NULL,'shareTotalBps',NULL,'availableBps',NULL,
      'pricePerPercentCents',NULL,'minShareBps',NULL,'palletPlaces',NULL,'palletPriceCents',NULL,
      'compartments',NULL,'description','','externalId','') END;
$$;
CREATE FUNCTION public.fr_share_json(s public.fr_shares) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',s.id,'revision',s.revision,'partnerId',s.partner_id,'lockerId',s.locker_id,
    'shareBps',s.share_bps,'investmentCents',s.investment_cents::text,'startOn',s.start_on,'endOn',s.end_on,
    'contractNo',s.contract_no,'status',s.status,'reservationId',s.reservation_id);
$$;
CREATE FUNCTION public.fr_reservation_json(r public.fr_reservations,financial boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',r.id,'revision',r.revision,'number',r.number,'partnerId',r.partner_id,'lockerId',r.locker_id,
    'shareBps',r.share_bps,'pricePerPercentCents',r.price_per_percent_cents::text,'netCents',r.net_cents::text,'vatBps',r.vat_bps,
    'vatCents',r.vat_cents::text,'grossCents',r.gross_cents::text,'receivedCents',r.received_cents::text,
    'status',CASE WHEN r.status IN ('reserved','contract','invoiced') AND r.received_cents=0 AND r.expires_at<=now() THEN 'expired' ELSE r.status END,
    'expiresAt',r.expires_at,'contractNo',CASE WHEN financial THEN r.contract_no ELSE '' END,
    'contractOn',CASE WHEN financial THEN r.contract_on END,'startOn',CASE WHEN financial THEN r.start_on END,
    'endOn',CASE WHEN financial THEN r.end_on END,'invoiceNo',CASE WHEN financial THEN r.invoice_no ELSE '' END,
    'invoiceOn',CASE WHEN financial THEN r.invoice_on END,'dueOn',CASE WHEN financial THEN r.due_on END,'paidOn',r.paid_on,
    'shareId',CASE WHEN financial THEN (SELECT id FROM public.fr_shares WHERE reservation_id=r.id) END,
    'note',r.note,'cancelReason',r.cancel_reason);
$$;
CREATE FUNCTION public.fr_month_json(m public.fr_monthly) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',m.id,'revision',m.revision,'lockerId',m.locker_id,'month',to_char(m.month,'YYYY-MM'),
    'complete',m.complete,'dataUntil',m.data_until,'parcels',m.parcels,'parcelRevenueCents',m.parcel_revenue_cents::text,
    'palletsRented',m.pallets_rented,'palletPriceCents',m.pallet_price_cents::text,'palletCapacity',m.pallet_capacity,
    'storageRevenueCents',(m.pallets_rented*m.pallet_price_cents)::text,'extrasRevenueCents',m.extras_revenue_cents::text,
    'otherRevenueCents',m.other_revenue_cents::text,'totalRevenueCents',m.total_revenue_cents::text,'note',m.note,
    'extraRows',coalesce((SELECT jsonb_agg(jsonb_build_object('extraId',e.extra_id,'rented',e.rented,'priceCents',e.price_cents::text,'capacity',e.capacity) ORDER BY e.extra_id)
      FROM public.fr_monthly_extras e WHERE e.monthly_id=m.id),'[]'::jsonb));
$$;
CREATE FUNCTION public.fr_payout_json(po public.fr_payouts) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',po.id,'revision',po.revision,'partnerId',po.partner_id,'periodStart',po.period_start,'periodEnd',po.period_end,
    'kind',po.kind,'status',po.status,'amountCents',po.amount_cents::text,'vatCents',po.vat_cents::text,
    'grossCents',po.gross_cents::text,'vatBps',po.vat_bps,'bankRevision',po.bank_revision,
    'maskedIban',CASE WHEN po.recipient_snapshot->>'iban' IS NOT NULL THEN left(po.recipient_snapshot->>'iban',4)||' … '||right(po.recipient_snapshot->>'iban',4) END,
    'bankValid',po.status='paid' OR EXISTS(SELECT 1 FROM public.fr_partners p WHERE p.id=po.partner_id
      AND p.bank_revision=po.bank_revision AND p.bank_verified_revision=p.bank_revision AND public.fr_can_financial(p)
      AND po.recipient_snapshot=jsonb_build_object('fullName',p.full_name,'companyName',p.company_name,'companyRegNo',p.company_reg_no,
        'address',p.address,'vatPayer',p.vat_payer,'vatNo',p.vat_no,'iban',p.iban)),
    'paidOn',po.paid_on,'reference',po.reference,'partnerInvoiceNo',po.partner_invoice_no);
$$;
CREATE FUNCTION public.fr_catalog() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
  SELECT coalesce(jsonb_agg(public.fr_locker_json(l,false,false) ORDER BY l.name,l.id),'[]'::jsonb)
  FROM public.fr_lockers l CROSS JOIN public.fr_settings c
  WHERE c.enabled AND c.catalog_enabled AND l.active AND l.for_sale AND l.opening_balance_verified AND l.status<>'closed';
$$;
CREATE FUNCTION public.fr_cabinet_ready() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
  SELECT jsonb_build_object('ready',enabled,'version','native-partner-cabinet-v1','catalogEnabled',enabled AND catalog_enabled) FROM public.fr_settings;
$$;
CREATE FUNCTION public.fr_cabinet_snapshot(p_scope text DEFAULT 'partner',p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid:=public.fr_actor(); admin boolean; financial boolean; p public.fr_partners; c public.fr_settings;
  result jsonb; k text; rows jsonb; truncated boolean:=false; d1 date:='1900-01-01'; d2 date:=current_date;
  reveal_bank boolean; search_value text; selected_id uuid; selected_locker uuid; selected_partner uuid; selected_view text;
BEGIN
  PERFORM public.fr_assert_keys(p_query,ARRAY['view','month','year','half','entityId','search']);
  IF p_scope NOT IN ('partner','admin') OR p_scope IS NULL THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid scope'; END IF;
  admin:=p_scope='admin' AND public.fr_is_admin();
  IF p_scope='admin' AND NOT admin THEN RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Admin required'; END IF;
  SELECT * INTO c FROM public.fr_settings;
  IF NOT admin AND NOT c.enabled THEN RAISE EXCEPTION USING ERRCODE='P3007',MESSAGE='Cabinet disabled'; END IF;
  SELECT * INTO p FROM public.fr_partners WHERE auth_user_id=actor;
  selected_id:=public.fr_uuid(p_query,'entityId',false);
  selected_view:=public.fr_text(p_query,'view',30);
  SELECT id INTO selected_partner FROM public.fr_partners WHERE id=selected_id AND (admin OR id=p.id);
  IF selected_partner IS NULL THEN
    SELECT partner_id INTO selected_partner FROM public.fr_reservations WHERE id=selected_id AND (admin OR partner_id=p.id);
  END IF;
  IF selected_partner IS NULL THEN
    SELECT partner_id INTO selected_partner FROM public.fr_shares WHERE id=selected_id AND (admin OR partner_id=p.id);
  END IF;
  IF selected_partner IS NULL THEN
    SELECT partner_id INTO selected_partner FROM public.fr_payouts WHERE id=selected_id AND (admin OR partner_id=p.id);
  END IF;
  SELECT id INTO selected_locker FROM public.fr_lockers WHERE id=selected_id AND (admin OR EXISTS(
    SELECT 1 FROM public.fr_shares WHERE locker_id=selected_id AND partner_id=p.id));
  IF selected_locker IS NULL THEN
    SELECT locker_id INTO selected_locker FROM public.fr_reservations WHERE id=selected_id AND (admin OR partner_id=p.id);
  END IF;
  IF selected_locker IS NULL THEN
    SELECT locker_id INTO selected_locker FROM public.fr_shares WHERE id=selected_id AND (admin OR partner_id=p.id);
  END IF;
  IF selected_locker IS NULL AND admin THEN
    SELECT locker_id INTO selected_locker FROM public.fr_monthly WHERE id=selected_id;
  END IF;
  financial:=admin OR coalesce(public.fr_can_financial(p),false);
  reveal_bank:=p_query->>'view' IN ('profile','partners','payouts');
  search_value:=lower(public.fr_text(p_query,'search',120));
  IF p_query ? 'month' THEN
    IF public.fr_text(p_query,'month',7,7) !~ '^[0-9]{4}-[0-9]{2}$' THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid month'; END IF;
    d1:=public.fr_date(jsonb_build_object('date',p_query->>'month'||'-01'),'date');
    d2:=least(current_date,(d1+interval '1 month - 1 day')::date);
  ELSIF p_query ? 'year' THEN
    IF public.fr_text(p_query,'year',4,4) !~ '^[0-9]{4}$' OR (p_query->>'year')::integer NOT BETWEEN 2020 AND 2100 THEN
      RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid year';
    END IF;
    d1:=make_date((p_query->>'year')::integer,1,1); d2:=least(current_date,(d1+interval '1 year - 1 day')::date);
    IF p_query ? 'half' THEN
      IF public.fr_text(p_query,'half',1,1) NOT IN ('1','2') THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid half'; END IF;
      d1:=make_date((p_query->>'year')::integer,CASE WHEN p_query->>'half'='1' THEN 1 ELSE 7 END,1);
      d2:=least(current_date,(d1+interval '6 months - 1 day')::date);
    END IF;
  END IF;
  result:=jsonb_build_object('schemaVersion','native-partner-cabinet-v1','mode','database','scope',p_scope,
    'profile',CASE WHEN p.id IS NOT NULL THEN public.fr_profile_json(p,coalesce(reveal_bank,false)) END,
    'permissions',jsonb_build_object('canEditProfile',true,'canAdminister',admin,'canReadFinancials',financial,
      'canReserve',c.enabled AND c.catalog_enabled AND p.id IS NOT NULL AND p.status IN ('pending','approved')
        AND public.fr_native_status(actor) IN ('pending','approved') AND (NOT c.require_approval OR financial)),
    'settings',jsonb_build_object('revision',c.revision,'enabled',c.enabled,'catalogEnabled',c.catalog_enabled,
      'holdDays',c.hold_days,'vatBps',c.vat_bps,'requireApproval',c.require_approval,'pendingMaxActive',c.pending_max_active),
    'profiles',coalesce((SELECT jsonb_agg(public.fr_profile_json(t,coalesce(reveal_bank,false))) FROM
      (SELECT * FROM public.fr_partners WHERE admin AND (search_value='' OR selected_view<>'partners' OR position(search_value IN lower(full_name||' '||email))>0)
        ORDER BY CASE WHEN id=selected_partner THEN 0 ELSE 1 END,full_name,id LIMIT 201) t),'[]'::jsonb),
    'lockers',coalesce((SELECT jsonb_agg(public.fr_locker_json(t,admin,financial AND (admin OR EXISTS(
      SELECT 1 FROM public.fr_shares WHERE partner_id=p.id AND locker_id=t.id AND end_on>=current_date)),
      c.catalog_enabled AND t.active AND t.for_sale AND t.opening_balance_verified AND t.status<>'closed')) FROM
      (SELECT * FROM public.fr_lockers l WHERE admin OR
        c.catalog_enabled AND l.active AND l.for_sale AND l.opening_balance_verified AND l.status<>'closed'
        OR EXISTS(SELECT 1 FROM public.fr_reservations WHERE partner_id=p.id AND locker_id=l.id)
        OR financial AND EXISTS(SELECT 1 FROM public.fr_shares WHERE partner_id=p.id AND locker_id=l.id)
       ORDER BY CASE WHEN id=selected_locker THEN 0 ELSE 1 END,name,id LIMIT 201) t),'[]'::jsonb),
    'extras',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'lockerId',t.locker_id,'kind',t.kind,'places',t.places,'priceCents',t.price_cents::text,'active',t.active))
      FROM (SELECT * FROM public.fr_extras WHERE admin AND (selected_locker IS NULL OR locker_id=selected_locker)
        ORDER BY locker_id,id LIMIT 201) t),'[]'::jsonb),
    'shares',coalesce((SELECT jsonb_agg(public.fr_share_json(t)) FROM
      (SELECT * FROM public.fr_shares WHERE financial AND (admin OR partner_id=p.id)
        AND (search_value='' OR selected_view<>'registry' OR position(search_value IN lower(contract_no))>0)
        ORDER BY CASE WHEN id=selected_id THEN 0 ELSE 1 END,start_on DESC,id LIMIT 201) t),'[]'::jsonb),
    'reservations',coalesce((SELECT jsonb_agg(public.fr_reservation_json(t,financial)) FROM
      (SELECT * FROM public.fr_reservations WHERE (admin OR partner_id=p.id)
        AND (search_value='' OR selected_view<>'reservations' OR position(search_value IN lower(number||' '||contract_no||' '||invoice_no))>0)
        ORDER BY CASE WHEN id=selected_id THEN 0 ELSE 1 END,created_at DESC,id LIMIT 201) t),'[]'::jsonb),
    'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'reservationId',t.reservation_id,'amountCents',t.amount_cents::text,
      'paidOn',t.paid_on,'reference',t.reference,'createdAt',t.created_at)) FROM
      (SELECT pm.* FROM public.fr_payments pm JOIN public.fr_reservations r ON r.id=pm.reservation_id
        WHERE financial AND (admin OR r.partner_id=p.id) AND (selected_id IS NULL OR selected_view<>'reservations' OR r.id=selected_id)
        ORDER BY pm.created_at DESC,pm.id LIMIT 201) t),'[]'::jsonb),
    'months',coalesce((SELECT jsonb_agg(public.fr_month_json(t)) FROM
      (SELECT * FROM public.fr_monthly WHERE admin AND (id=selected_id OR month BETWEEN d1 AND d2)
        ORDER BY CASE WHEN id=selected_id THEN 0 ELSE 1 END,month DESC,locker_id LIMIT 201) t),'[]'::jsonb),
    'earnings',coalesce((SELECT jsonb_agg(jsonb_build_object('partnerId',t.partner_id,'lockerId',t.locker_id,'month',to_char(t.month,'YYYY-MM'),
      'complete',t.complete,'dataUntil',t.data_until,'parcels',t.parcels,'lockerRevenueCents',t.locker_revenue_cents::text,
      'partnerRevenueCents',t.partner_revenue_cents::text,'shareBps',t.share_bps)) FROM
      (SELECT * FROM public.fr_earning_rows(d1,d2) WHERE financial AND (admin OR partner_id=p.id)
        ORDER BY month DESC,locker_id,partner_id LIMIT 201) t),'[]'::jsonb),
    'payouts',coalesce((SELECT jsonb_agg(public.fr_payout_json(t)) FROM
      (SELECT * FROM public.fr_payouts WHERE financial AND (admin OR partner_id=p.id)
        AND (selected_id=id OR NOT(p_query ? 'year' OR p_query ? 'month') OR period_start<=d2 AND period_end>=d1)
        ORDER BY CASE WHEN id=selected_id THEN 0 ELSE 1 END,period_start DESC,id LIMIT 201) t),'[]'::jsonb),
    'payoutLines',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'payoutId',t.payout_id,'lockerId',t.locker_id,
      'amountCents',t.amount_cents::text,'sourceRevision',t.source_revision)) FROM
      (SELECT pl.* FROM public.fr_payout_lines pl JOIN public.fr_payouts po ON po.id=pl.payout_id
        WHERE financial AND (admin OR po.partner_id=p.id) AND (selected_id IS NULL OR selected_view<>'payouts' OR po.id=selected_id)
        ORDER BY po.period_start DESC,pl.id LIMIT 201) t),'[]'::jsonb),
    'audit',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id::text,'at',t.at,'actorId',t.actor_id,'action',t.action,'entityId',t.entity_id,'detail',t.detail)) FROM
      (SELECT * FROM public.fr_audit WHERE admin ORDER BY at DESC,id DESC LIMIT 201) t),'[]'::jsonb));
  FOREACH k IN ARRAY ARRAY['profiles','lockers','extras','shares','reservations','payments','months','earnings','payouts','payoutLines','audit'] LOOP
    rows:=result->k;
    IF jsonb_array_length(rows)>200 THEN
      truncated:=true;
      result:=jsonb_set(result,ARRAY[k],(SELECT jsonb_agg(value ORDER BY ordinality) FROM jsonb_array_elements(rows) WITH ORDINALITY WHERE ordinality<=200));
    END IF;
  END LOOP;
  RETURN result||jsonb_build_object('limits',jsonb_build_object('maxRows',200,'truncated',truncated));
END $$;

CREATE FUNCTION public.fr_cabinet_export(p_report text,p_query jsonb DEFAULT '{}',p_scope text DEFAULT 'partner')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE actor uuid:=public.fr_actor(); admin boolean; p public.fr_partners; financial boolean; result jsonb;
  d1 date:='1900-01-01'; d2 date:='2100-12-31'; selected_id uuid; search_value text;
BEGIN
  PERFORM public.fr_assert_keys(p_query,ARRAY['view','month','year','half','entityId','search']);
  IF p_scope IS NULL OR p_scope NOT IN ('admin','partner') OR p_report IS NULL OR
    p_report NOT IN ('partners','reservations','registry','monthly','payouts') THEN
    RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid report';
  END IF;
  admin:=p_scope='admin' AND public.fr_is_admin();
  IF p_scope='admin' AND NOT admin OR NOT admin AND p_report='partners' THEN
    RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Admin required';
  END IF;
  IF NOT admin AND NOT(SELECT enabled FROM public.fr_settings) THEN RAISE EXCEPTION USING ERRCODE='P3007',MESSAGE='Cabinet disabled'; END IF;
  SELECT * INTO p FROM public.fr_partners WHERE auth_user_id=actor;
  financial:=admin OR coalesce(public.fr_can_financial(p),false);
  IF NOT financial AND p_report<>'reservations' THEN RAISE EXCEPTION USING ERRCODE='P3003',MESSAGE='Financial access denied'; END IF;
  selected_id:=public.fr_uuid(p_query,'entityId',false);
  search_value:=lower(public.fr_text(p_query,'search',120));
  IF p_query ? 'month' THEN
    IF public.fr_text(p_query,'month',7,7) !~ '^[0-9]{4}-[0-9]{2}$' THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid month'; END IF;
    d1:=public.fr_date(jsonb_build_object('date',p_query->>'month'||'-01'),'date'); d2:=(d1+interval '1 month - 1 day')::date;
  ELSIF p_query ? 'year' THEN
    IF public.fr_text(p_query,'year',4,4) !~ '^[0-9]{4}$' OR (p_query->>'year')::integer NOT BETWEEN 2020 AND 2100 THEN
      RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid year';
    END IF;
    d1:=make_date((p_query->>'year')::integer,1,1); d2:=(d1+interval '1 year - 1 day')::date;
    IF p_query ? 'half' THEN
      IF public.fr_text(p_query,'half',1,1) NOT IN ('1','2') THEN RAISE EXCEPTION USING ERRCODE='P3001',MESSAGE='Invalid half'; END IF;
      d1:=make_date((p_query->>'year')::integer,CASE WHEN p_query->>'half'='1' THEN 1 ELSE 7 END,1);
      d2:=(d1+interval '6 months - 1 day')::date;
    END IF;
  END IF;
  CASE p_report
  WHEN 'partners' THEN
    SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
      SELECT jsonb_build_array(id::text,full_name,email,partner_type,company_name,company_reg_no,status,iban,
        bank_revision::text,bank_verified_revision::text,vat_payer::text,vat_no) AS row
      FROM public.fr_partners WHERE (selected_id IS NULL OR id=selected_id)
        AND (search_value='' OR position(search_value IN lower(full_name||' '||email))>0)
      ORDER BY full_name,id LIMIT 10001) t;
  WHEN 'reservations' THEN
    SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
      SELECT jsonb_build_array(r.id::text,r.number,l.name,r.partner_id::text,r.status,r.share_bps::text,
        r.net_cents::text,r.vat_cents::text,r.gross_cents::text,r.received_cents::text,
        CASE WHEN financial THEN r.contract_no ELSE '' END,CASE WHEN financial THEN r.invoice_no ELSE '' END,
        r.expires_at::text) AS row
      FROM public.fr_reservations r JOIN public.fr_lockers l ON l.id=r.locker_id
      WHERE (admin OR r.partner_id=p.id) AND r.created_at::date BETWEEN d1 AND d2
        AND (selected_id IS NULL OR r.id=selected_id)
        AND (search_value='' OR position(search_value IN lower(r.number||' '||r.contract_no||' '||r.invoice_no))>0)
      ORDER BY r.created_at,r.id LIMIT 10001) t;
  WHEN 'registry' THEN
    SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
      SELECT jsonb_build_array(s.id::text,s.partner_id::text,l.name,s.share_bps::text,s.investment_cents::text,
        s.start_on::text,s.end_on::text,s.contract_no,s.status) AS row
      FROM public.fr_shares s JOIN public.fr_lockers l ON l.id=s.locker_id
      WHERE (admin OR s.partner_id=p.id) AND s.start_on<=d2 AND s.end_on>=d1
        AND (selected_id IS NULL OR s.id=selected_id)
        AND (search_value='' OR position(search_value IN lower(s.contract_no))>0)
      ORDER BY s.start_on,s.id LIMIT 10001) t;
  WHEN 'monthly' THEN
    IF admin THEN
      SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
        SELECT jsonb_build_array(m.id::text,l.name,to_char(m.month,'YYYY-MM'),m.complete::text,m.data_until::text,
          m.parcels::text,m.parcel_revenue_cents::text,(m.pallets_rented*m.pallet_price_cents)::text,m.extras_revenue_cents::text,
          m.other_revenue_cents::text,m.total_revenue_cents::text) AS row
        FROM public.fr_monthly m JOIN public.fr_lockers l ON l.id=m.locker_id WHERE m.month BETWEEN d1 AND d2
          AND (selected_id IS NULL OR m.id=selected_id OR m.locker_id=selected_id)
        ORDER BY m.month,l.name LIMIT 10001) t;
    ELSE
      SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
        SELECT jsonb_build_array(l.name,to_char(e.month,'YYYY-MM'),e.complete::text,e.data_until::text,
          e.parcels::text,e.locker_revenue_cents::text,e.partner_revenue_cents::text) AS row
        FROM public.fr_earning_rows(d1,least(d2,current_date)) e JOIN public.fr_lockers l ON l.id=e.locker_id
        WHERE e.partner_id=p.id AND (selected_id IS NULL OR e.locker_id=selected_id) ORDER BY e.month,l.name LIMIT 10001) t;
    END IF;
  WHEN 'payouts' THEN
    SELECT coalesce(jsonb_agg(row),'[]'::jsonb) INTO result FROM (
      SELECT jsonb_build_array(po.id::text,po.partner_id::text,po.period_start::text,po.period_end::text,po.kind,po.status,
        po.amount_cents::text,po.vat_cents::text,po.gross_cents::text,po.vat_bps::text,
        po.recipient_snapshot->>'fullName',po.recipient_snapshot->>'companyName',
        CASE WHEN admin THEN po.recipient_snapshot->>'iban' END,
        po.paid_on::text,po.reference,po.partner_invoice_no,po.calculation_version) AS row
      FROM public.fr_payouts po
      WHERE (admin OR po.partner_id=p.id) AND po.period_start<=d2 AND po.period_end>=d1
        AND (selected_id IS NULL OR po.id=selected_id)
      ORDER BY po.period_start,po.id LIMIT 10001) t;
  END CASE;
  IF jsonb_array_length(result)>10000 THEN RAISE EXCEPTION USING ERRCODE='P3009',MESSAGE='Narrow report period'; END IF;
  IF (SELECT count(*) FROM public.fr_audit WHERE actor_id=actor AND action LIKE 'export:%' AND at>now()-interval '1 minute')>=20 THEN
    RAISE EXCEPTION USING ERRCODE='P3008',MESSAGE='Export rate limit';
  END IF;
  INSERT INTO public.fr_audit(actor_id,action,detail) VALUES(actor,'export:'||p_report,jsonb_build_object('rowCount',jsonb_array_length(result),'from',d1,'until',d2));
  RETURN jsonb_build_object('report',p_report,'rows',result);
END $$;

-- Public product images only; never store identity documents or bank files in
-- this bucket. Existing marketplace buckets/policies are not changed.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('fr-lockers','fr-lockers',true,2097152,ARRAY['image/webp']);
CREATE POLICY fr_locker_images_read ON storage.objects FOR SELECT TO anon,authenticated USING(bucket_id='fr-lockers');
CREATE POLICY fr_locker_images_admin ON storage.objects FOR ALL TO authenticated
  USING(bucket_id='fr-lockers' AND public.fr_is_admin())
  WITH CHECK(bucket_id='fr-lockers' AND public.fr_is_admin() AND name ~ '^[0-9a-f-]{36}\.webp$');
-- Restrictive guards prevent a pre-existing broad permissive policy from
-- granting ordinary authenticated users write access to the new bucket.
CREATE POLICY fr_locker_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated
  WITH CHECK(bucket_id<>'fr-lockers' OR public.fr_is_admin() AND name ~ '^[0-9a-f-]{36}\.webp$');
CREATE POLICY fr_locker_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated
  USING(bucket_id<>'fr-lockers' OR public.fr_is_admin())
  WITH CHECK(bucket_id<>'fr-lockers' OR public.fr_is_admin() AND name ~ '^[0-9a-f-]{36}\.webp$');
CREATE POLICY fr_locker_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated
  USING(bucket_id<>'fr-lockers' OR public.fr_is_admin());

-- Final explicit ACL reset includes helper functions that receive inherited
-- EXECUTE from Supabase defaults. Never blanket-grant fr_* to a browser role.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'fr\_%' ESCAPE '\' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.signature);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.marketplace_partner_review(uuid,uuid,text,integer,text,uuid),
  public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_partner_review(uuid,uuid,text,integer,text,uuid),
  public.marketplace_partner_submit(uuid,text,jsonb,uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fr_cabinet_ready(),public.fr_catalog() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fr_cabinet_snapshot(text,jsonb),
  public.fr_cabinet_command(text,jsonb,uuid,integer),public.fr_cabinet_export(text,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fr_is_admin() TO anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
