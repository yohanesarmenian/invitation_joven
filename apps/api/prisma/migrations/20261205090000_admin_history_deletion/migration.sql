BEGIN;

-- Ordinary writes and parent cascades still cannot rewrite append-only
-- history. The two owner-owned functions below remove history explicitly.
CREATE OR REPLACE FUNCTION public.protect_rsvp_change_history() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  table_owner oid := (SELECT relowner FROM pg_class WHERE oid = TG_RELID);
BEGIN
  IF NOT pg_has_role(session_user, table_owner, 'MEMBER')
    AND NOT (
      TG_OP IN ('UPDATE', 'DELETE')
      AND pg_trigger_depth() = 1
      AND current_user = pg_get_userbyid(table_owner)
    ) THEN
    RAISE EXCEPTION 'RSVP change history is append-only' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_checkin_arrivals() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  table_owner oid := (SELECT relowner FROM pg_class WHERE oid = TG_RELID);
BEGIN
  IF NOT pg_has_role(session_user, table_owner, 'MEMBER')
    AND NOT (
      TG_OP IN ('UPDATE', 'DELETE')
      AND pg_trigger_depth() = 1
      AND current_user = pg_get_userbyid(table_owner)
    ) THEN
    RAISE EXCEPTION 'Arrival history is append-only' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION public.admin_filter_history(items jsonb, key_name text, target text)
RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(item ORDER BY ord), '[]'::jsonb)
  FROM jsonb_array_elements(items) WITH ORDINALITY AS entries(item, ord)
  WHERE item->>key_name IS DISTINCT FROM target;
$$;

CREATE FUNCTION public.delete_admin_invitation(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM id FROM public.invitations WHERE id = target FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.catering_snapshots
  SET payload = jsonb_set(payload, '{rows}',
    public.admin_filter_history(payload->'rows', 'invitationId', target::text))
  WHERE payload->'rows' @> jsonb_build_array(jsonb_build_object('invitationId', target));

  DELETE FROM public.checkin_arrivals
  WHERE checkin_record_id IN (SELECT id FROM public.checkin_records WHERE invitation_id = target);
  DELETE FROM public.checkin_records WHERE invitation_id = target;
  DELETE FROM public.checkin_passes WHERE invitation_id = target;
  DELETE FROM public.walkin_registrations WHERE invitation_id = target;
  UPDATE public.walkin_registrations
  SET reviewed_match_ids = reviewed_match_ids - target::text
  WHERE reviewed_match_ids ? target::text;
  DELETE FROM public.reception_actions WHERE invitation_id = target;

  DELETE FROM public.rsvp_change_events
  WHERE rsvp_id IN (SELECT id FROM public.rsvps WHERE invitation_id = target);
  DELETE FROM public.rsvps WHERE invitation_id = target;
  DELETE FROM public.guest_messages WHERE invitation_id = target;
  DELETE FROM public.invitees WHERE invitation_id = target;
  DELETE FROM public.invitation_events WHERE invitation_id = target;
  DELETE FROM public.invitations WHERE id = target;
  RETURN true;
END;
$$;

CREATE FUNCTION public.delete_admin_event(target uuid)
RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  affected_rsvps uuid[];
  reset_rsvps uuid[];
  affected_invitations uuid[];
  event_selection jsonb := jsonb_build_array(jsonb_build_object('eventId', target));
BEGIN
  PERFORM id FROM public.events WHERE id = target FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- RSVP and eligibility writers can lock the invitation before the event.
  -- Fail without changes if one of them already holds a conflicting lock.
  PERFORM i.id
  FROM public.invitations i
  WHERE i.id IN (
    SELECT invitation_id FROM public.invitation_events WHERE event_id = target
    UNION
    SELECT r.invitation_id FROM public.rsvps r
    JOIN public.rsvp_event_selections s ON s.rsvp_id = r.id WHERE s.event_id = target
    UNION
    SELECT invitation_id FROM public.checkin_records WHERE event_id = target
    UNION
    SELECT invitation_id FROM public.reception_actions WHERE event_id = target
  )
  ORDER BY i.id FOR UPDATE NOWAIT;

  UPDATE public.catering_snapshots
  SET payload = jsonb_set(jsonb_set(payload, '{rows}',
    public.admin_filter_history(payload->'rows', 'eventId', target::text)), '{events}',
    public.admin_filter_history(payload->'events', 'id', target::text))
  WHERE payload->'events' @> jsonb_build_array(jsonb_build_object('id', target))
     OR payload->'rows' @> event_selection;

  -- Retain the version and operation ID, while preventing a deleted scope
  -- from being mistaken for a previously requested all-events freeze.
  UPDATE public.catering_snapshots
  SET payload = jsonb_set(payload, '{scope,eventId}', 'null'::jsonb)
    || '{"deletedScope":true}'::jsonb
  WHERE payload#>>'{scope,eventId}' = target::text;

  DELETE FROM public.checkin_arrivals
  WHERE checkin_record_id IN (SELECT id FROM public.checkin_records WHERE event_id = target);
  DELETE FROM public.checkin_records WHERE event_id = target;
  DELETE FROM public.walkin_registrations
  WHERE operation_id IN (SELECT operation_id FROM public.reception_actions WHERE event_id = target);
  DELETE FROM public.reception_actions WHERE event_id = target;

  SELECT coalesce(array_agg(rsvp_id), ARRAY[]::uuid[]) INTO affected_rsvps
  FROM public.rsvp_event_selections WHERE event_id = target;
  DELETE FROM public.rsvp_event_selections WHERE event_id = target;

  SELECT coalesce(array_agg(r.id), ARRAY[]::uuid[]) INTO reset_rsvps
  FROM public.rsvps r WHERE r.id = ANY(affected_rsvps) AND r.status = 'ACCEPTED'
    AND NOT EXISTS (
      SELECT FROM public.rsvp_event_selections s WHERE s.rsvp_id = r.id AND s.attending
    );

  -- Clear only the removed event from historical selections. Revisions that
  -- cover other events keep their other values and non-event changes.
  DELETE FROM public.rsvp_change_events
  WHERE (previous_values->'eventSelections' @> event_selection
      OR updated_values->'eventSelections' @> event_selection)
    AND coalesce(public.admin_filter_history(previous_values->'eventSelections', 'eventId', target::text), '[]'::jsonb) = '[]'::jsonb
    AND coalesce(public.admin_filter_history(updated_values->'eventSelections', 'eventId', target::text), '[]'::jsonb) = '[]'::jsonb;

  UPDATE public.rsvp_change_events
  SET previous_values = CASE WHEN previous_values ? 'eventSelections' THEN
        jsonb_set(previous_values, '{eventSelections}',
          public.admin_filter_history(previous_values->'eventSelections', 'eventId', target::text))
      ELSE previous_values END,
      updated_values = CASE WHEN updated_values ? 'eventSelections' THEN
        jsonb_set(updated_values, '{eventSelections}',
          public.admin_filter_history(updated_values->'eventSelections', 'eventId', target::text))
      ELSE updated_values END,
      changes = public.admin_filter_history(changes, 'field', 'events')
  WHERE previous_values->'eventSelections' @> event_selection
     OR updated_values->'eventSelections' @> event_selection;

  DELETE FROM public.checkin_passes p
  WHERE p.rsvp_id = ANY(reset_rsvps)
    AND NOT EXISTS (
      SELECT FROM public.checkin_records c WHERE c.checkin_pass_id = p.id
    );
  DELETE FROM public.rsvp_attendees WHERE rsvp_id = ANY(reset_rsvps);
  DELETE FROM public.rsvp_event_selections WHERE rsvp_id = ANY(reset_rsvps);
  UPDATE public.rsvps
  SET status = 'PENDING', public_party_mode = NULL, submitted_at = NULL,
      submitted_by_admin_user_id = NULL, dietary_notes = NULL, guest_note = NULL,
      admin_override_reason = NULL
  WHERE id = ANY(reset_rsvps);

  -- Legacy writers may leave an out-of-date mode in the RSVP column.
  UPDATE public.rsvps r
  SET version = version + 1, last_updated_at = clock_timestamp(),
      public_party_mode = CASE WHEN EXISTS (
        SELECT FROM public.rsvp_change_events h
        WHERE h.rsvp_id = r.id AND h.revision = r.version
          AND h.updated_values->>'status' = 'ACCEPTED'
          AND h.updated_values->>'partyMode' = r.public_party_mode::text
      ) THEN public_party_mode END
  WHERE r.id = ANY(affected_rsvps);

  UPDATE public.invitations i
  SET updated_at = greatest(clock_timestamp(), i.updated_at + interval '1 millisecond')
  WHERE i.id IN (SELECT invitation_id FROM public.invitation_events WHERE event_id = target);
  DELETE FROM public.invitation_events WHERE event_id = target;

  DELETE FROM public.events WHERE id = target;
  SELECT coalesce(array_agg(invitation_id), ARRAY[]::uuid[]) INTO affected_invitations
  FROM public.rsvps WHERE id = ANY(affected_rsvps);
  RETURN affected_invitations;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_filter_history(jsonb, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.delete_admin_invitation(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.delete_admin_event(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitation_app') THEN
    GRANT EXECUTE ON FUNCTION public.delete_admin_invitation(uuid) TO invitation_app;
    GRANT EXECUTE ON FUNCTION public.delete_admin_event(uuid) TO invitation_app;
  END IF;
END;
$$;

COMMIT;
