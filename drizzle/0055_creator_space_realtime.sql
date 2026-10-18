CREATE FUNCTION notify_creator_space_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  submission_key text;
  owner_key text;
BEGIN
  IF TG_TABLE_NAME = 'freelance_submissions' THEN
    submission_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
    owner_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.freelancer_profile_id ELSE NEW.freelancer_profile_id END;
  ELSE
    submission_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.submission_id ELSE NEW.submission_id END;
    SELECT freelancer_profile_id INTO owner_key FROM freelance_submissions WHERE id = submission_key;
  END IF;
  IF owner_key IS NOT NULL THEN
    PERFORM pg_notify('creator_space_changes', json_build_object('submissionId', submission_key, 'ownerId', owner_key)::text);
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER creator_space_submission_change AFTER INSERT OR UPDATE OR DELETE ON freelance_submissions FOR EACH ROW EXECUTE FUNCTION notify_creator_space_change();--> statement-breakpoint
CREATE TRIGGER creator_space_message_change AFTER INSERT OR UPDATE OR DELETE ON freelance_discussion_messages FOR EACH ROW EXECUTE FUNCTION notify_creator_space_change();
