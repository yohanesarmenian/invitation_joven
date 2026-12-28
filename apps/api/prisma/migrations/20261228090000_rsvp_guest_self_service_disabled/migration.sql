ALTER TABLE "rsvps" ADD COLUMN "guest_self_service_disabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_guest_self_service_disabled_accepted_check" CHECK (NOT "guest_self_service_disabled" OR "status" = 'ACCEPTED');

-- delete_admin_event resets RSVPs to PENDING without knowing this column; any non-ACCEPTED row gets the guest form back.
CREATE FUNCTION public.reset_rsvp_guest_self_service() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.status <> 'ACCEPTED' THEN
    NEW.guest_self_service_disabled := false;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rsvps_reset_guest_self_service
BEFORE INSERT OR UPDATE OF status ON public.rsvps
FOR EACH ROW EXECUTE FUNCTION public.reset_rsvp_guest_self_service();
