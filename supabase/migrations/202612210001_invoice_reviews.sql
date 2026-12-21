-- Prepared locally. Apply only after backup/rehearsal and coordinated release.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE public.invoice_review_periods (
  period_start date PRIMARY KEY,
  revision integer NOT NULL CHECK (revision > 0),
  edits jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(edits) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.invoice_review_holds (
  period_start date NOT NULL REFERENCES public.invoice_review_periods(period_start),
  line_key text NOT NULL,
  rejected boolean NOT NULL,
  reason text NOT NULL,
  source_item jsonb NOT NULL,
  PRIMARY KEY (period_start, line_key)
);
CREATE TABLE public.invoice_review_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period_start date NOT NULL,
  actor_id uuid,
  action text NOT NULL,
  before_value jsonb,
  after_value jsonb NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.invoice_review_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_review_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_review_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_review_periods, public.invoice_review_holds,
  public.invoice_review_audit FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.invoice_review_periods, public.invoice_review_holds TO service_role;
GRANT SELECT, INSERT ON public.invoice_review_audit TO service_role;
REVOKE ALL ON SEQUENCE public.invoice_review_audit_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SEQUENCE public.invoice_review_audit_id_seq TO service_role;

-- Source excludes buyer/contact/payment credentials. JSON equality covers all inputs,
-- including existing invoices and current consent/party information.
CREATE FUNCTION public.invoice_review_snapshot(p_period date) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE finish date; source jsonb; workspace jsonb;
BEGIN
  IF p_period IS NULL OR extract(day FROM p_period) NOT IN (1,16) THEN RAISE EXCEPTION 'invalid_period'; END IF;
  finish := CASE WHEN extract(day FROM p_period)=1 THEN p_period+15
    ELSE (date_trunc('month',p_period)+interval '1 month')::date END;
  IF finish::timestamp AT TIME ZONE 'UTC' > now() THEN RAISE EXCEPTION 'open_period'; END IF;
  SELECT jsonb_build_object(
    'orders',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',id,'order_number',order_number,'paid_at',paid_at,'items',items,
      'total_cents',total_cents,'total_amount',total_amount,'delivery_fee',delivery_fee,
      'promo_discount_cents',promo_discount_cents) ORDER BY id)
      FROM public.orders WHERE payment_status='paid'
      AND paid_at >= p_period::timestamp AT TIME ZONE 'UTC'
      AND paid_at < finish::timestamp AT TIME ZONE 'UTC'),'[]'::jsonb),
    'sellers',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'user_id',user_id,'legal_name',legal_name,
      'registration_number',registration_number,'vat_number',vat_number,
      'legal_address',legal_address,'bank_name',bank_name,'bank_iban',bank_iban,
      'self_billing_agreed',self_billing_agreed,
      'self_billing_agreement_version',self_billing_agreement_version,
      'delivery_mode',delivery_mode) ORDER BY id) FROM public.sellers),'[]'::jsonb),
    'listings',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'vat_rate',vat_rate) ORDER BY id)
      FROM public.listings WHERE id::text IN (
        SELECT lower(ref.id)
        FROM public.orders o CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) item
        CROSS JOIN LATERAL (VALUES(item->>'listing_id'),(item->>'id')) ref(id)
        WHERE o.payment_status='paid'
        AND o.paid_at >= p_period::timestamp AT TIME ZONE 'UTC'
        AND o.paid_at < finish::timestamp AT TIME ZONE 'UTC')),'[]'::jsonb),
    'invoices',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'seller_id',i.seller_id,
      'order_ids',coalesce((SELECT jsonb_agg(DISTINCT l.order_id) FROM public.invoice_lines l
        WHERE l.invoice_id=i.id),'[]'::jsonb)) ORDER BY i.id)
      FROM public.invoices i WHERE i.period_start=p_period),'[]'::jsonb)
  ) INTO source;
  SELECT to_jsonb(w) INTO workspace FROM public.invoice_review_periods w WHERE period_start=p_period;
  RETURN jsonb_build_object('source',source,'sourceVersion',md5(source::text),
    'revision',coalesce((workspace->>'revision')::integer,0),'edits',coalesce(workspace->'edits','[]'::jsonb),
    'holds',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.line_key)
      FROM public.invoice_review_holds h WHERE period_start=p_period),'[]'::jsonb),
    'audit',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM public.invoice_review_audit a
      WHERE period_start=p_period),'[]'::jsonb));
END $$;

CREATE FUNCTION public.invoice_review_mutate(
  p_period date, p_revision integer, p_source_version text, p_action text,
  p_actor uuid DEFAULT NULL, p_reason text DEFAULT '',
  p_edits jsonb DEFAULT '[]', p_keys jsonb DEFAULT '[]',
  p_invoice jsonb DEFAULT NULL, p_lines jsonb DEFAULT '[]'
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE current_state jsonb; previous jsonb; new_revision integer; doc uuid;
  number text; seller public.sellers%ROWTYPE; finish date; result jsonb;
BEGIN
  -- Shared by every new write path; table locks also exclude old application writes.
  PERFORM pg_advisory_xact_lock(210001, (p_period-date '2000-01-01')::integer);
  LOCK TABLE public.orders, public.sellers, public.listings IN SHARE MODE;
  LOCK TABLE public.invoices, public.invoice_review_periods, public.invoice_review_holds IN SHARE ROW EXCLUSIVE MODE;
  current_state := public.invoice_review_snapshot(p_period);
  IF p_revision IS NULL OR (current_state->>'revision')::integer <> p_revision
    OR current_state->>'sourceVersion' IS DISTINCT FROM p_source_version THEN
    RAISE EXCEPTION 'stale_review' USING ERRCODE='40001';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('save','reject','reopen','approve','automatic') THEN RAISE EXCEPTION 'invalid_action'; END IF;
  IF p_action <> 'automatic' AND (p_actor IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 2000) THEN
    RAISE EXCEPTION 'actor_and_reason_required';
  END IF;
  previous := jsonb_build_object('revision',p_revision,'edits',current_state->'edits','holds',current_state->'holds');
  IF p_action='automatic' AND p_revision<>0 THEN RAISE EXCEPTION 'manual_review_required'; END IF;
  IF jsonb_typeof(p_edits)<>'array' OR jsonb_typeof(p_keys)<>'array'
    OR jsonb_array_length(p_edits)>5000 THEN RAISE EXCEPTION 'invalid_review_payload'; END IF;
  IF p_action IN ('reject','reopen','approve') AND jsonb_array_length(p_keys)=0 THEN RAISE EXCEPTION 'empty_group'; END IF;
  new_revision := CASE WHEN p_action='automatic' THEN 0 ELSE p_revision+1 END;
  IF p_action<>'automatic' THEN
    INSERT INTO public.invoice_review_periods(period_start,revision,edits)
    VALUES(p_period,new_revision,CASE WHEN p_action='save' THEN p_edits ELSE current_state->'edits' END)
    ON CONFLICT (period_start) DO UPDATE SET revision=excluded.revision,edits=excluded.edits,updated_at=now();
  END IF;
  IF p_action IN ('reject','reopen') THEN
    FOR result IN SELECT value FROM jsonb_array_elements(p_keys) LOOP
      IF p_action='reopen' AND EXISTS(SELECT 1 FROM public.invoice_review_holds
        WHERE period_start=p_period AND line_key=result#>>'{}') THEN
        UPDATE public.invoice_review_holds SET rejected=false,reason=p_reason
          WHERE period_start=p_period AND line_key=result#>>'{}';
        CONTINUE;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(current_state->'source'->'orders') o
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(o->'items')='array' AND jsonb_array_length(o->'items')>0
          THEN o->'items' ELSE '[null]'::jsonb END) WITH ORDINALITY item(value,idx)
        WHERE o->>'id'||':'||(idx-1)::text=result#>>'{}') THEN RAISE EXCEPTION 'unknown_line'; END IF;
      INSERT INTO public.invoice_review_holds(period_start,line_key,rejected,reason,source_item)
      SELECT p_period,result#>>'{}',p_action='reject',p_reason,item.value
        FROM jsonb_array_elements(current_state->'source'->'orders') o
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(o->'items')='array' AND jsonb_array_length(o->'items')>0
          THEN o->'items' ELSE '[null]'::jsonb END) WITH ORDINALITY item(value,idx)
        WHERE o->>'id'||':'||(idx-1)::text=result#>>'{}'
      ON CONFLICT (period_start,line_key) DO UPDATE SET rejected=excluded.rejected,
        reason=excluded.reason,source_item=excluded.source_item;
    END LOOP;
  END IF;
  IF p_action IN ('approve','automatic') THEN
    IF EXISTS (SELECT 1 FROM public.invoice_review_holds WHERE period_start=p_period AND rejected
      AND p_keys ? line_key) THEN RAISE EXCEPTION 'rejected_group'; END IF;
    SELECT * INTO STRICT seller FROM public.sellers WHERE id=(p_invoice->>'seller_id')::uuid;
    IF NOT seller.self_billing_agreed
      OR coalesce(seller.self_billing_agreement_version,'2.0')<>'2.0'
      OR coalesce(trim(seller.legal_name),'')='' OR coalesce(trim(seller.bank_iban),'')='' THEN
      RAISE EXCEPTION 'seller_not_ready';
    END IF;
    IF jsonb_typeof(p_lines)<>'array' OR jsonb_array_length(p_lines)=0
      OR jsonb_array_length(p_lines)<>jsonb_array_length(p_keys) THEN RAISE EXCEPTION 'incomplete_group'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) l
      WHERE NOT p_keys ? (l->>'source_key')
      OR (l->>'net_cents')::bigint+(l->>'commission_cents')::bigint<>(l->>'line_gross_cents')::bigint
      OR (l->>'line_gross_cents')::bigint<=0 OR (l->>'net_cents')::bigint<0
      OR (l->>'quantity')::numeric<=0 OR (l->>'unit_price_cents')::bigint<=0
      OR (l->>'quantity')::numeric*(l->>'unit_price_cents')::bigint<>(l->>'line_gross_cents')::bigint
      OR (l->>'vat_rate')::integer NOT IN (0,5,12,21)
      OR (l->>'commission_rate')::numeric NOT BETWEEN 0 AND 100
      OR (l->>'vat_amount_cents')::bigint+(l->>'ex_vat_cents')::bigint<>(l->>'line_gross_cents')::bigint
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(current_state->'source'->'orders') o
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(o->'items')='array' AND jsonb_array_length(o->'items')>0
          THEN o->'items' ELSE '[null]'::jsonb END) WITH ORDINALITY item(value,idx)
        WHERE o->>'id'=l->>'order_id' AND o->>'id'||':'||(idx-1)::text=l->>'source_key')) THEN
      RAISE EXCEPTION 'invalid_totals';
    END IF;
    IF (SELECT count(DISTINCT l->>'source_key') FROM jsonb_array_elements(p_lines) l)<>jsonb_array_length(p_lines)
      OR (SELECT sum((l->>'line_gross_cents')::bigint) FROM jsonb_array_elements(p_lines) l)
        IS DISTINCT FROM (p_invoice->>'total_gross_cents')::bigint
      OR (SELECT sum((l->>'commission_cents')::bigint) FROM jsonb_array_elements(p_lines) l)
        IS DISTINCT FROM (p_invoice->>'total_commission_cents')::bigint+(p_invoice->>'commission_vat_cents')::bigint
      OR (SELECT sum((l->>'vat_amount_cents')::bigint) FROM jsonb_array_elements(p_lines) l)
        IS DISTINCT FROM (p_invoice->>'total_product_vat_cents')::bigint
      OR (p_invoice->>'total_ex_vat_cents')::bigint+(p_invoice->>'total_product_vat_cents')::bigint
        IS DISTINCT FROM (p_invoice->>'total_gross_cents')::bigint
      OR (p_invoice->>'courier_order_count')::integer IS DISTINCT FROM
        (CASE WHEN seller.delivery_mode='courier' THEN
          (SELECT count(DISTINCT l->>'order_id')::integer FROM jsonb_array_elements(p_lines) l) ELSE 0 END)
      OR (p_invoice->>'courier_fee_cents')::bigint IS DISTINCT FROM (p_invoice->>'courier_order_count')::bigint*350
      OR (p_invoice->>'total_gross_cents')::bigint-(p_invoice->>'total_commission_cents')::bigint
        -(p_invoice->>'commission_vat_cents')::bigint-(p_invoice->>'courier_fee_cents')::bigint
        IS DISTINCT FROM (p_invoice->>'total_net_cents')::bigint THEN RAISE EXCEPTION 'unbalanced_invoice'; END IF;
    finish := CASE WHEN extract(day FROM p_period)=1 THEN p_period+14
      ELSE (date_trunc('month',p_period)+interval '1 month - 1 day')::date END;
    number := public.next_invoice_number();
    PERFORM set_config('app.invoice_review_commit','on',true);
    INSERT INTO public.invoices(invoice_number,seller_id,period_start,period_end,
      total_gross_cents,total_ex_vat_cents,total_product_vat_cents,total_commission_cents,
      commission_vat_rate,commission_vat_cents,courier_fee_cents,courier_order_count,total_net_cents,
      seller_legal_name,seller_reg_number,seller_vat_number,seller_legal_address,seller_bank_name,seller_bank_iban,status)
    VALUES(number,seller.id,p_period,finish,(p_invoice->>'total_gross_cents')::integer,
      (p_invoice->>'total_ex_vat_cents')::integer,(p_invoice->>'total_product_vat_cents')::integer,
      (p_invoice->>'total_commission_cents')::integer,21,(p_invoice->>'commission_vat_cents')::integer,
      (p_invoice->>'courier_fee_cents')::integer,(p_invoice->>'courier_order_count')::integer,
      (p_invoice->>'total_net_cents')::integer,seller.legal_name,seller.registration_number,seller.vat_number,
      seller.legal_address,seller.bank_name,seller.bank_iban,'draft') RETURNING id INTO doc;
    INSERT INTO public.invoice_lines(invoice_id,order_id,order_number,order_date,product_title,
      quantity,unit,unit_price_cents,line_gross_cents,commission_rate,commission_cents,net_cents,
      line_order,vat_rate,vat_amount_cents,ex_vat_cents)
    SELECT doc,l.order_id,l.order_number,l.order_date,l.product_title,l.quantity,l.unit,l.unit_price_cents,
      l.line_gross_cents,l.commission_rate,l.commission_cents,l.net_cents,(e.idx-1)::integer,
      l.vat_rate,l.vat_amount_cents,l.ex_vat_cents
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY e(value,idx)
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.invoice_lines,e.value) l;
    result := jsonb_build_object('invoiceId',doc,'invoiceNumber',number);
  ELSE
    result := jsonb_build_object('saved',true);
  END IF;
  -- Any reviewed period remains manual-only. Old automatic code cannot bypass holds.
  INSERT INTO public.invoice_review_audit(period_start,actor_id,action,before_value,after_value,reason)
  VALUES(p_period,p_actor,p_action,previous,
    jsonb_build_object('revision',new_revision,'edits',CASE WHEN p_action='save' THEN p_edits ELSE current_state->'edits' END,
      'keys',p_keys,'invoiceId',doc,'sourceVersion',p_source_version),p_reason);
  RETURN result||jsonb_build_object('revision',new_revision);
END $$;

CREATE FUNCTION public.invoice_review_legacy_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.invoice_review_periods WHERE period_start=NEW.period_start)
    AND current_setting('app.invoice_review_commit',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'manual_review_required';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_review_no_legacy_insert BEFORE INSERT ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.invoice_review_legacy_guard();
REVOKE ALL ON FUNCTION public.invoice_review_snapshot(date),
  public.invoice_review_mutate(date,integer,text,text,uuid,text,jsonb,jsonb,jsonb,jsonb),
  public.invoice_review_legacy_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_review_snapshot(date),
  public.invoice_review_mutate(date,integer,text,text,uuid,text,jsonb,jsonb,jsonb,jsonb) TO service_role;
-- Refuse to commit if inherited memberships/default ACLs defeat append-only audit.
DO $$
BEGIN
  IF has_table_privilege('service_role','public.invoice_review_audit','UPDATE')
    OR has_table_privilege('service_role','public.invoice_review_audit','DELETE')
    OR has_table_privilege('service_role','public.invoice_review_audit','TRUNCATE')
    OR has_sequence_privilege('service_role','public.invoice_review_audit_id_seq','UPDATE') THEN
    RAISE EXCEPTION 'invoice_review_audit_privileges_not_restricted';
  END IF;
END $$;
COMMIT;
