-- Preview/test DB first. This migration does not enroll or rewrite old orders.
-- Application flag ORDER_TRACKING_ENABLED=true enrolls newly created orders.
BEGIN;

CREATE TABLE public.order_tracking_orders (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  access_nonce uuid NOT NULL DEFAULT gen_random_uuid(),
  link_expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  last_link_sent_at timestamptz NOT NULL DEFAULT now(),
  is_test boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_tracking_shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.order_tracking_orders(order_id),
  seller_id uuid NOT NULL,
  seller_name text NOT NULL,
  -- Stable positions in the immutable checkout items array, not listing IDs.
  allocations jsonb NOT NULL CHECK (jsonb_typeof(allocations) = 'array' AND jsonb_array_length(allocations) > 0),
  state text NOT NULL DEFAULT 'awaiting_confirmation'
    CHECK (state IN ('awaiting_confirmation','preparing','handed_over','ready','collected','cancelled')),
  method text NOT NULL CHECK (method IN ('locker','courier','express')),
  original_destination jsonb NOT NULL,
  destination jsonb NOT NULL,
  confirmed_at timestamptz,
  first_promised_ready_at timestamptz,
  promised_ready_at timestamptz,
  promise_verified boolean NOT NULL DEFAULT false,
  handed_over_at timestamptz,
  ready_at timestamptz,
  collected_at timestamptz,
  collect_by timestamptz,
  locker_code text,
  locker_code_assigned_at timestamptz,
  locker_code_assigned_by uuid,
  issue text,
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_tracking_shipments_order ON public.order_tracking_shipments(order_id);
CREATE INDEX order_tracking_shipments_seller ON public.order_tracking_shipments(seller_id,state);
CREATE TABLE public.order_tracking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.order_tracking_orders(order_id),
  shipment_id uuid REFERENCES public.order_tracking_shipments(id),
  actor_id uuid,
  kind text NOT NULL,
  -- Never store PINs, tokens, contact details or provider response bodies here.
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_tracking_events_order ON public.order_tracking_events(order_id,created_at);
CREATE TABLE public.order_tracking_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.order_tracking_events(id),
  audience text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','push','sms')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','in_flight','sent','review')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  claim_token uuid,
  provider_id text,
  outcome text,
  UNIQUE(event_id,audience,channel)
);
CREATE INDEX order_tracking_outbox_pending ON public.order_tracking_outbox(state,available_at);

ALTER TABLE public.order_tracking_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tracking_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tracking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tracking_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_tracking_orders, public.order_tracking_shipments,
  public.order_tracking_events, public.order_tracking_outbox FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.order_tracking_orders, public.order_tracking_shipments,
  public.order_tracking_events, public.order_tracking_outbox TO service_role;
CREATE POLICY tracking_orders_service ON public.order_tracking_orders FOR SELECT TO service_role USING (true);
CREATE POLICY tracking_shipments_service ON public.order_tracking_shipments FOR SELECT TO service_role USING (true);
CREATE POLICY tracking_events_service ON public.order_tracking_events FOR SELECT TO service_role USING (true);
CREATE POLICY tracking_outbox_service ON public.order_tracking_outbox FOR SELECT TO service_role USING (true);

CREATE FUNCTION public.order_tracking_emit(
  p_order uuid, p_shipment uuid, p_actor uuid, p_kind text, p_details jsonb DEFAULT '{}',
  p_audience text DEFAULT 'buyer'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE event_id uuid;
BEGIN
  INSERT INTO order_tracking_events(order_id,shipment_id,actor_id,kind,details)
    VALUES(p_order,p_shipment,p_actor,p_kind,p_details) RETURNING id INTO event_id;
  INSERT INTO order_tracking_outbox(event_id,audience,channel)
    VALUES(event_id,p_audience,'email'),(event_id,p_audience,'push');
  IF p_kind IN ('ready','collection_due') THEN
    INSERT INTO order_tracking_outbox(event_id,audience,channel) VALUES(event_id,p_audience,'sms');
  END IF;
  RETURN event_id;
END $$;

CREATE FUNCTION public.order_tracking_initialize(p_order_id uuid,p_is_test boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ord public.orders%ROWTYPE; sid uuid; entry record; allocations jsonb; producer text;
BEGIN
  SELECT * INTO STRICT ord FROM orders WHERE id=p_order_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM order_tracking_orders WHERE order_id=p_order_id) THEN
    RETURN (SELECT to_jsonb(t) FROM order_tracking_orders t WHERE order_id=p_order_id);
  END IF;
  IF ord.created_at < now()-interval '10 minutes' OR jsonb_typeof(ord.items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(ord.items)=0 THEN RAISE EXCEPTION 'New complete orders only'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(ord.items) i
    WHERE nullif(i->>'seller_id','') IS NULL OR i->>'quantity' IS NULL OR (i->>'quantity')::numeric <= 0
      OR (i->>'quantity')::numeric <> trunc((i->>'quantity')::numeric)) THEN
    RAISE EXCEPTION 'Invalid order allocation';
  END IF;
  INSERT INTO order_tracking_orders(order_id,is_test) VALUES(p_order_id,p_is_test);
  FOR entry IN SELECT i->>'seller_id' seller FROM jsonb_array_elements(ord.items) i GROUP BY i->>'seller_id' LOOP
    sid:=entry.seller::uuid;
    SELECT coalesce(farm_name,name,'Ražotājs') INTO producer FROM sellers WHERE id=sid;
    IF producer IS NULL THEN RAISE EXCEPTION 'Seller unavailable'; END IF;
    SELECT jsonb_agg(jsonb_build_object('itemIndex',n-1,'quantity',(i->>'quantity')::integer))
      INTO allocations FROM jsonb_array_elements(ord.items) WITH ORDINALITY x(i,n) WHERE i->>'seller_id'=sid::text;
    INSERT INTO order_tracking_shipments(order_id,seller_id,seller_name,allocations,method,original_destination,destination)
      VALUES(p_order_id,sid,producer,allocations,coalesce(ord.delivery_type,'locker'),
        coalesce(ord.delivery_info,'{}'),coalesce(ord.delivery_info,'{}'));
  END LOOP;
  PERFORM order_tracking_emit(p_order_id,NULL,NULL,'created');
  IF ord.payment_status='paid' THEN
    PERFORM order_tracking_emit(p_order_id,NULL,NULL,'paid');
    FOR sid IN SELECT DISTINCT seller_id FROM order_tracking_shipments WHERE order_id=p_order_id LOOP
      PERFORM order_tracking_emit(p_order_id,NULL,NULL,'seller_paid','{}',sid::text);
    END LOOP;
  END IF;
  RETURN (SELECT to_jsonb(t) FROM order_tracking_orders t WHERE order_id=p_order_id);
END $$;

CREATE FUNCTION public.order_tracking_transition(p_shipment_id uuid,p_actor_id uuid,p_revision integer,p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.order_tracking_shipments%ROWTYPE; ord public.orders%ROWTYPE; admin boolean;
  action text:=p_command->>'action'; at_time timestamptz:=clock_timestamp(); promised timestamptz;
  deadline timestamptz; reason text; local_drop boolean; sid uuid; parts jsonb; remainder jsonb;
  alloc record; requested integer; old_quantity integer; all_ready boolean; all_collected boolean;
BEGIN
  -- All commands on an order serialize on the same order row, including split.
  SELECT order_id INTO sid FROM order_tracking_shipments WHERE id=p_shipment_id;
  SELECT * INTO STRICT ord FROM orders WHERE id=sid FOR UPDATE;
  SELECT * INTO STRICT s FROM order_tracking_shipments WHERE id=p_shipment_id FOR UPDATE;
  at_time:=clock_timestamp();
  SELECT coalesce((raw_app_meta_data->>'is_super_admin')::boolean,false)
    INTO admin FROM auth.users WHERE id=p_actor_id;
  IF NOT coalesce(admin,false) AND NOT EXISTS(SELECT 1 FROM sellers WHERE id=s.seller_id AND user_id=p_actor_id)
    THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  IF s.revision<>p_revision THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='40001'; END IF;
  IF action='revoke_link' THEN
    IF NOT coalesce(admin,false) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    UPDATE order_tracking_orders SET access_nonce=gen_random_uuid(),link_expires_at=at_time,
      last_link_sent_at=at_time-interval '16 minutes' WHERE order_id=s.order_id;
    INSERT INTO order_tracking_events(order_id,shipment_id,actor_id,kind)
      VALUES(s.order_id,s.id,p_actor_id,'access_revoked');
    RETURN '{"ok":true}'::jsonb;
  END IF;
  IF ord.payment_status IS DISTINCT FROM 'paid' OR ord.status IN ('pending','cancelled')
    THEN RAISE EXCEPTION 'Paid active order required'; END IF;
  IF s.state IN ('collected','cancelled') THEN RAISE EXCEPTION 'Terminal shipment'; END IF;
  reason:=nullif(btrim(p_command->>'reason'),'');
  IF length(reason)>500 THEN RAISE EXCEPTION 'Reason too long'; END IF;
  IF s.locker_code IS NOT NULL THEN reason:=replace(reason,s.locker_code,'[kods paslēpts]'); END IF;
  IF action='assign_code' AND nullif(p_command->>'lockerCode','') IS NOT NULL THEN
    reason:=replace(reason,p_command->>'lockerCode','[kods paslēpts]');
  END IF;
  reason:=left(reason,500);
  IF action='confirm' THEN
    IF s.state<>'awaiting_confirmation' THEN RAISE EXCEPTION 'Already confirmed'; END IF;
    promised:=(p_command->>'promisedReadyAt')::timestamptz;
    IF promised IS NULL OR promised<=at_time OR promised>at_time+interval '30 days' THEN
      RAISE EXCEPTION 'Future promise required'; END IF;
    SELECT coalesce((to_jsonb(home_locker_ids) ? (s.destination->>'locker_id')),false)
      INTO local_drop FROM sellers WHERE id=s.seller_id;
    UPDATE order_tracking_shipments SET state='preparing',confirmed_at=at_time,
      first_promised_ready_at=promised,promised_ready_at=promised,promise_verified=coalesce(admin OR local_drop,false)
      WHERE id=s.id;
  ELSIF action='promise' THEN
    IF s.confirmed_at IS NULL OR reason IS NULL THEN RAISE EXCEPTION 'Confirmation and reason required'; END IF;
    promised:=(p_command->>'promisedReadyAt')::timestamptz;
    IF promised IS NULL OR promised<=at_time OR promised>at_time+interval '30 days'
      OR s.state NOT IN ('preparing','handed_over') THEN RAISE EXCEPTION 'Invalid promise'; END IF;
    UPDATE order_tracking_shipments SET promised_ready_at=promised,promise_verified=coalesce(admin,false) WHERE id=s.id;
  ELSIF action='assign_code' THEN
    IF NOT coalesce(admin,false) THEN RAISE EXCEPTION 'Only super admin assigns locker codes' USING ERRCODE='42501'; END IF;
    IF s.method<>'locker' OR s.confirmed_at IS NULL OR s.state NOT IN ('preparing','handed_over') THEN
      RAISE EXCEPTION 'Confirm delivery before assigning a code'; END IF;
    IF coalesce(p_command->>'lockerCode','') !~ '^[A-Za-z0-9-]{4,32}$' THEN RAISE EXCEPTION 'Valid manual locker code required'; END IF;
    IF s.locker_code IS NOT NULL AND reason IS NULL THEN RAISE EXCEPTION 'Code correction requires a reason'; END IF;
    UPDATE order_tracking_shipments SET locker_code=p_command->>'lockerCode',
      locker_code_assigned_at=at_time,locker_code_assigned_by=p_actor_id WHERE id=s.id;
  ELSIF action='clear_code' THEN
    IF NOT coalesce(admin,false) THEN RAISE EXCEPTION 'Only super admin clears locker codes' USING ERRCODE='42501'; END IF;
    IF s.method<>'locker' OR s.state NOT IN ('preparing','handed_over') OR reason IS NULL OR s.locker_code IS NULL THEN
      RAISE EXCEPTION 'Code and correction reason required before deposit'; END IF;
    UPDATE order_tracking_shipments SET locker_code=NULL,locker_code_assigned_at=NULL,locker_code_assigned_by=NULL WHERE id=s.id;
  ELSIF action='handover' THEN
    IF s.state<>'preparing' THEN RAISE EXCEPTION 'Prepare before handover'; END IF;
    UPDATE order_tracking_shipments SET state='handed_over',handed_over_at=at_time WHERE id=s.id;
  ELSIF action='ready' THEN
    IF s.method<>'locker' OR s.state NOT IN ('preparing','handed_over')
      OR p_command->>'atDestination' IS DISTINCT FROM 'true'
      OR nullif(s.destination->>'locker_id','') IS NULL THEN RAISE EXCEPTION 'Destination deposit must be confirmed'; END IF;
    IF NOT coalesce(admin,false) AND s.state='handed_over' THEN
      RAISE EXCEPTION 'Operator must verify transferred delivery'; END IF;
    deadline:=(p_command->>'collectBy')::timestamptz;
    IF deadline IS NULL OR deadline<=at_time OR deadline>at_time+interval '7 days'
      THEN RAISE EXCEPTION 'Valid collection deadline required'; END IF;
    IF p_command ? 'lockerCode' THEN RAISE EXCEPTION 'Deposit cannot supply or overwrite a code'; END IF;
    IF s.locker_code IS NULL OR s.locker_code_assigned_at IS NULL OR s.locker_code_assigned_by IS NULL THEN
      RAISE EXCEPTION 'Super admin must assign the locker code before deposit'; END IF;
    UPDATE order_tracking_shipments SET state='ready',ready_at=at_time,collect_by=deadline,issue=NULL WHERE id=s.id;
  ELSIF action='collect' THEN
    IF s.state<>'ready' THEN RAISE EXCEPTION 'Ready before collection'; END IF;
    UPDATE order_tracking_shipments SET state='collected',collected_at=at_time WHERE id=s.id;
  ELSIF action='deliver' THEN
    IF NOT coalesce(admin,false) OR s.method='locker' OR s.state NOT IN ('preparing','handed_over') THEN
      RAISE EXCEPTION 'Operator courier delivery only'; END IF;
    UPDATE order_tracking_shipments SET state='collected',ready_at=at_time,collected_at=at_time WHERE id=s.id;
  ELSIF action='issue' THEN
    IF reason IS NULL THEN RAISE EXCEPTION 'Issue description required'; END IF;
    UPDATE order_tracking_shipments SET issue=reason WHERE id=s.id;
  ELSIF action='cancel' THEN
    IF NOT coalesce(admin,false) OR reason IS NULL OR s.state='ready' THEN RAISE EXCEPTION 'Operator review required'; END IF;
    UPDATE order_tracking_shipments SET state='cancelled',issue=reason WHERE id=s.id;
  ELSIF action='move' THEN
    IF NOT coalesce(admin,false) OR reason IS NULL OR p_command->>'buyerConsented' IS DISTINCT FROM 'true'
      OR s.state NOT IN ('awaiting_confirmation','preparing','handed_over')
      OR s.method<>'locker' OR jsonb_typeof(p_command->'destination') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Consented operator destination change required'; END IF;
    UPDATE order_tracking_shipments SET destination=p_command->'destination',promise_verified=false,
      locker_code=NULL,locker_code_assigned_at=NULL,locker_code_assigned_by=NULL WHERE id=s.id;
  ELSIF action='split' THEN
    IF s.state NOT IN ('awaiting_confirmation','preparing') THEN RAISE EXCEPTION 'Split before handover'; END IF;
    IF s.locker_code IS NOT NULL THEN RAISE EXCEPTION 'Super admin must clear the assigned code before splitting'; END IF;
    parts:=p_command->'allocations';
    IF jsonb_typeof(parts) IS DISTINCT FROM 'array' OR jsonb_array_length(parts)=0
      OR jsonb_array_length(parts)>jsonb_array_length(s.allocations) THEN RAISE EXCEPTION 'Invalid allocation'; END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(parts)) <>
       (SELECT count(DISTINCT (a->>'itemIndex')::integer) FROM jsonb_array_elements(parts) a) THEN
      RAISE EXCEPTION 'Duplicate allocation'; END IF;
    remainder:='[]';
    FOR alloc IN SELECT * FROM jsonb_array_elements(s.allocations) x(a) LOOP
      old_quantity:=(alloc.a->>'quantity')::integer;
      SELECT (a->>'quantity')::integer INTO requested FROM jsonb_array_elements(parts) a
        WHERE a->>'itemIndex'=alloc.a->>'itemIndex';
      requested:=coalesce(requested,0);
      IF requested<0 OR requested>old_quantity THEN RAISE EXCEPTION 'Invalid split quantity'; END IF;
      IF requested<old_quantity THEN remainder:=remainder || jsonb_build_array(
        jsonb_build_object('itemIndex',(alloc.a->>'itemIndex')::integer,'quantity',old_quantity-requested)); END IF;
    END LOOP;
    IF jsonb_array_length(remainder)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(parts) a
      WHERE (a->>'quantity')::integer<=0 OR NOT EXISTS(
        SELECT 1 FROM jsonb_array_elements(s.allocations) x WHERE x->>'itemIndex'=a->>'itemIndex'))
      THEN RAISE EXCEPTION 'Split must preserve all original quantities'; END IF;
    UPDATE order_tracking_shipments SET allocations=remainder WHERE id=s.id;
    INSERT INTO order_tracking_shipments(order_id,seller_id,seller_name,allocations,method,
      original_destination,destination,state,confirmed_at,first_promised_ready_at,promised_ready_at,promise_verified)
      VALUES(s.order_id,s.seller_id,s.seller_name,parts,s.method,s.original_destination,s.destination,
        s.state,s.confirmed_at,s.first_promised_ready_at,s.promised_ready_at,s.promise_verified);
  ELSE RAISE EXCEPTION 'Unknown tracking action';
  END IF;
  UPDATE order_tracking_shipments SET revision=revision+1,updated_at=at_time WHERE id=s.id;
  PERFORM order_tracking_emit(s.order_id,s.id,p_actor_id,action,jsonb_build_object(
    'previousState',s.state,'previousPromise',s.promised_ready_at,'reason',reason,'revision',s.revision+1,
    'nextState',(SELECT state FROM order_tracking_shipments WHERE id=s.id),
    'promisedReadyAt',(SELECT promised_ready_at FROM order_tracking_shipments WHERE id=s.id),
    'destinationLockerId',(SELECT destination->>'locker_id' FROM order_tracking_shipments WHERE id=s.id),
    'source',CASE WHEN admin THEN 'operator_manual' ELSE 'seller_manual' END),
    CASE WHEN action IN ('assign_code','clear_code') THEN s.seller_id::text ELSE 'buyer' END);
  SELECT bool_and(state IN ('ready','collected','cancelled')),bool_and(state IN ('collected','cancelled'))
    INTO all_ready,all_collected FROM order_tracking_shipments WHERE order_id=s.order_id;
  -- Legacy projection is informational; payment state and financial snapshots never change.
  PERFORM set_config('app.order_tracking_write',s.order_id::text,true);
  UPDATE orders SET status=CASE WHEN NOT EXISTS(
      SELECT 1 FROM order_tracking_shipments WHERE order_id=s.order_id AND state<>'cancelled') THEN 'cancelled'
    WHEN all_collected AND EXISTS(
      SELECT 1 FROM order_tracking_shipments WHERE order_id=s.order_id AND state='collected') THEN 'delivered'
    WHEN all_ready AND EXISTS(SELECT 1 FROM order_tracking_shipments WHERE order_id=s.order_id AND state='ready') THEN 'shipped'
    ELSE 'processing' END,
    seller_confirmations=CASE WHEN NOT EXISTS(
      SELECT 1 FROM order_tracking_shipments WHERE order_id=s.order_id AND seller_id=s.seller_id
        AND state<>'cancelled' AND confirmed_at IS NULL)
      AND EXISTS(SELECT 1 FROM order_tracking_shipments WHERE order_id=s.order_id AND seller_id=s.seller_id AND confirmed_at IS NOT NULL)
    THEN coalesce(seller_confirmations,'{}') || jsonb_build_object(s.seller_id::text,
      jsonb_build_object('confirmed_at',(SELECT min(confirmed_at) FROM order_tracking_shipments
        WHERE order_id=s.order_id AND seller_id=s.seller_id)))
    ELSE seller_confirmations END WHERE id=s.order_id;
  IF all_ready AND action='ready' AND NOT EXISTS(SELECT 1 FROM order_tracking_events
    WHERE order_id=s.order_id AND kind='all_ready') THEN
    PERFORM order_tracking_emit(s.order_id,NULL,NULL,'all_ready');
  END IF;
  RETURN (SELECT to_jsonb(t)-'locker_code' FROM order_tracking_shipments t WHERE id=s.id);
END $$;

CREATE FUNCTION public.order_tracking_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM order_tracking_orders WHERE order_id=OLD.id) THEN RETURN NEW; END IF;
  IF current_setting('role',true)='authenticated' OR
    nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role'='authenticated' THEN
    RAISE EXCEPTION 'Use authenticated tracking API';
  END IF;
  IF NEW.items IS DISTINCT FROM OLD.items OR NEW.delivery_info IS DISTINCT FROM OLD.delivery_info
    OR NEW.seller_ids IS DISTINCT FROM OLD.seller_ids THEN RAISE EXCEPTION 'Tracked checkout snapshot is immutable'; END IF;
  IF current_setting('app.order_tracking_write',true)=OLD.id::text THEN RETURN NEW; END IF;
  IF NEW.locker_code IS DISTINCT FROM OLD.locker_code OR NEW.seller_confirmations IS DISTINCT FROM OLD.seller_confirmations
    THEN RAISE EXCEPTION 'Use tracking transitions'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    OLD.status='pending' AND NEW.status='paid' AND OLD.payment_status IN ('awaiting','failed') AND NEW.payment_status='paid'
  ) THEN RAISE EXCEPTION 'Use tracking transitions'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_tracking_guard BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.order_tracking_guard();

CREATE FUNCTION public.order_tracking_paid_event() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE producer uuid;
BEGIN
  IF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM 'paid'
    AND EXISTS(SELECT 1 FROM order_tracking_orders WHERE order_id=NEW.id) THEN
    PERFORM order_tracking_emit(NEW.id,NULL,NULL,'paid');
    FOR producer IN SELECT DISTINCT seller_id FROM order_tracking_shipments WHERE order_id=NEW.id LOOP
      PERFORM order_tracking_emit(NEW.id,NULL,NULL,'seller_paid','{}',producer::text);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_tracking_paid_event AFTER UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.order_tracking_paid_event();

-- A seller's old broad orders SELECT must not expose other producers' items.
-- API projections provide the owned shipment data; old untracked reads stay intact.
CREATE FUNCTION public.order_tracking_legacy_read_allowed(p_order_id uuid,p_buyer_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT NOT EXISTS(SELECT 1 FROM order_tracking_orders WHERE order_id=p_order_id)
    OR p_buyer_id=auth.uid()
    OR coalesce((nullif(current_setting('request.jwt.claims',true),'')::jsonb
      ->'app_metadata'->>'is_super_admin')::boolean,false);
$$;
REVOKE ALL ON FUNCTION public.order_tracking_legacy_read_allowed(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.order_tracking_legacy_read_allowed(uuid,uuid) TO authenticated,service_role;
CREATE POLICY order_tracking_private_projection ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated
  USING(public.order_tracking_legacy_read_allowed(id,buyer_id));

CREATE FUNCTION public.order_tracking_renew(p_order_number text) RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t public.order_tracking_orders%ROWTYPE;
BEGIN
  SELECT x.* INTO t FROM order_tracking_orders x JOIN orders o ON o.id=x.order_id
    WHERE o.order_number=p_order_number FOR UPDATE OF x;
  IF NOT FOUND OR t.last_link_sent_at>now()-interval '15 minutes' THEN RETURN; END IF;
  UPDATE order_tracking_orders SET last_link_sent_at=now(),
    access_nonce=CASE WHEN link_expires_at<now() THEN gen_random_uuid() ELSE access_nonce END,
    link_expires_at=CASE WHEN link_expires_at<now() THEN now()+interval '30 days' ELSE link_expires_at END
    WHERE order_id=t.order_id;
  PERFORM order_tracking_emit(t.order_id,NULL,NULL,'link_requested');
END $$;

CREATE FUNCTION public.order_tracking_reminders() RETURNS integer LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s record; kind text; audience text; total integer:=0;
BEGIN
  FOR s IN SELECT x.*,o.paid_at FROM order_tracking_shipments x JOIN orders o ON o.id=x.order_id
    WHERE o.payment_status='paid' AND x.state NOT IN ('collected','cancelled') FOR UPDATE OF x SKIP LOCKED LOOP
    kind:=NULL; audience:='buyer';
    IF s.state='awaiting_confirmation' AND s.paid_at<now()-interval '30 minutes' THEN
      kind:='seller_reminder'; audience:=s.seller_id::text;
    ELSIF s.state='ready' AND s.collect_by<now()+interval '6 hours' THEN kind:='collection_due';
    ELSIF s.state IN ('preparing','handed_over') AND s.promised_ready_at<now() THEN kind:='late';
    END IF;
    IF kind IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_tracking_events e
      WHERE e.shipment_id=s.id AND e.kind=kind AND
        (kind<>'late' OR e.created_at>=s.updated_at)) THEN
      PERFORM order_tracking_emit(s.order_id,s.id,NULL,kind,'{}',audience); total:=total+1;
    END IF;
  END LOOP;
  RETURN total;
END $$;

CREATE FUNCTION public.order_tracking_claim_job() RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE job public.order_tracking_outbox%ROWTYPE;
BEGIN
  -- An ambiguous provider outcome is never silently retried (SMS may lack idempotency).
  UPDATE order_tracking_outbox SET state='review',outcome='expired_lease_unknown_outcome'
    WHERE state='in_flight' AND lease_until<now();
  SELECT * INTO job FROM order_tracking_outbox WHERE state='pending' AND available_at<=now()
    AND attempts<3 ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE order_tracking_outbox SET state='in_flight',attempts=attempts+1,lease_until=now()+interval '5 minutes',
    claim_token=gen_random_uuid() WHERE id=job.id RETURNING * INTO job;
  RETURN to_jsonb(job);
END $$;
CREATE FUNCTION public.order_tracking_finish_job(p_id uuid,p_claim uuid,p_result text,p_provider_id text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_result NOT IN ('accepted','retry','review','not_applicable') THEN RAISE EXCEPTION 'Invalid result'; END IF;
  UPDATE order_tracking_outbox SET
    state=CASE WHEN p_result IN ('accepted','not_applicable') THEN 'sent'
      WHEN p_result='retry' AND attempts<3 THEN 'pending' ELSE 'review' END,
    available_at=now()+interval '10 minutes',provider_id=p_provider_id,outcome=p_result,lease_until=NULL
    WHERE id=p_id AND claim_token=p_claim AND state='in_flight';
  IF NOT FOUND THEN RAISE EXCEPTION 'Lost notification lease'; END IF;
END $$;

CREATE FUNCTION public.order_tracking_public_averages(p_seller_ids uuid[])
RETURNS TABLE(seller_id uuid,average_confirmation_hours numeric,average_ready_hours numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH completed AS (
    SELECT s.order_id,s.seller_id,o.paid_at,min(s.confirmed_at) confirmed_at,max(s.ready_at) ready_at
    FROM order_tracking_shipments s JOIN order_tracking_orders t ON t.order_id=s.order_id
      JOIN orders o ON o.id=s.order_id
    WHERE s.seller_id=ANY(p_seller_ids) AND cardinality(p_seller_ids)<=200 AND NOT t.is_test
      AND o.payment_status='paid' AND o.paid_at>=now()-interval '90 days' AND s.method='locker'
    GROUP BY s.order_id,s.seller_id,o.paid_at
    HAVING bool_and(s.state IN ('ready','collected') AND s.confirmed_at IS NOT NULL AND s.ready_at IS NOT NULL)
      AND min(s.confirmed_at)>=o.paid_at AND max(s.ready_at)>=max(s.confirmed_at)
  )
  SELECT c.seller_id,round(avg(extract(epoch FROM (c.confirmed_at-c.paid_at))/3600),1),
    round(avg(extract(epoch FROM (c.ready_at-c.paid_at))/3600),1)
    FROM completed c GROUP BY c.seller_id;
$$;

REVOKE ALL ON FUNCTION public.order_tracking_emit(uuid,uuid,uuid,text,jsonb,text),
  public.order_tracking_initialize(uuid,boolean),public.order_tracking_transition(uuid,uuid,integer,jsonb),
  public.order_tracking_guard(),public.order_tracking_paid_event(),public.order_tracking_renew(text),
  public.order_tracking_reminders(),public.order_tracking_claim_job(),
  public.order_tracking_finish_job(uuid,uuid,text,text),
  public.order_tracking_public_averages(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.order_tracking_initialize(uuid,boolean),
  public.order_tracking_transition(uuid,uuid,integer,jsonb),public.order_tracking_renew(text),
  public.order_tracking_reminders(),public.order_tracking_claim_job(),
  public.order_tracking_finish_job(uuid,uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_tracking_public_averages(uuid[]) TO anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
