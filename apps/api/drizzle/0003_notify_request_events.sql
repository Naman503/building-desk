-- Announce every new request event on the request_events channel, so API instances can push
-- live updates. NOTIFY is delivered on commit, so rolled-back changes are never announced.
-- The payload carries only ids and the fields needed to decide who may see the event.
CREATE FUNCTION notify_request_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  SELECT building_id, tenant_id, assignee_id INTO r
  FROM maintenance_requests WHERE id = NEW.request_id;

  PERFORM pg_notify('request_events', json_build_object(
    'eventId', NEW.id,
    'requestId', NEW.request_id,
    'type', NEW.type,
    'visibility', NEW.visibility,
    'buildingId', r.building_id,
    'tenantId', r.tenant_id,
    'assigneeId', r.assignee_id
  )::text);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER request_events_notify
AFTER INSERT ON request_events
FOR EACH ROW EXECUTE FUNCTION notify_request_event();
