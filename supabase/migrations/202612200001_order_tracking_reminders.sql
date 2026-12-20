-- Forward fix: disambiguate the local reminder kind from events.kind.
-- Does not enroll orders, rewrite history or send notifications.
BEGIN;
CREATE OR REPLACE FUNCTION public.order_tracking_reminders() RETURNS integer LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s record; reminder_kind text; audience text; total integer:=0;
BEGIN
  FOR s IN SELECT x.*,o.paid_at FROM order_tracking_shipments x JOIN orders o ON o.id=x.order_id
    WHERE o.payment_status='paid' AND x.state NOT IN ('collected','cancelled') FOR UPDATE OF x SKIP LOCKED LOOP
    reminder_kind:=NULL; audience:='buyer';
    IF s.state='awaiting_confirmation' AND s.paid_at<now()-interval '30 minutes' THEN
      reminder_kind:='seller_reminder'; audience:=s.seller_id::text;
    ELSIF s.state='ready' AND s.collect_by<now()+interval '6 hours' THEN reminder_kind:='collection_due';
    ELSIF s.state IN ('preparing','handed_over') AND s.promised_ready_at<now() THEN reminder_kind:='late';
    END IF;
    IF reminder_kind IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_tracking_events e
      WHERE e.shipment_id=s.id AND e.kind=reminder_kind AND
        (reminder_kind<>'late' OR e.created_at>=s.updated_at)) THEN
      PERFORM order_tracking_emit(s.order_id,s.id,NULL,reminder_kind,'{}',audience); total:=total+1;
    END IF;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.order_tracking_reminders() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.order_tracking_reminders() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
