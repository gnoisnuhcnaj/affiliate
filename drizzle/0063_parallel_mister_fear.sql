CREATE TABLE "freelance_discussion_followers" (
 "submission_id" text NOT NULL,
 "staff_id" text NOT NULL,
 "after_ordinal" bigint NOT NULL,
 "created_at" text NOT NULL,
 CONSTRAINT "freelance_discussion_followers_submission_id_staff_id_pk" PRIMARY KEY("submission_id","staff_id")
);
--> statement-breakpoint
ALTER TABLE "freelance_discussion_followers" ADD CONSTRAINT "freelance_discussion_followers_submission_id_freelance_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."freelance_submissions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "freelance_discussion_followers" ADD CONSTRAINT "freelance_discussion_followers_staff_id_team_members_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
INSERT INTO freelance_discussion_followers (submission_id, staff_id, after_ordinal, created_at)
SELECT historical.submission_id, historical.staff_id,
 coalesce((SELECT max(ordinal) FROM freelance_discussion_messages m WHERE m.submission_id = historical.submission_id), 0), CURRENT_TIMESTAMP::text
FROM (
 SELECT submission_id, staff_id FROM freelance_discussion_messages WHERE staff_id IS NOT NULL
 UNION SELECT submission_id, reviewer_id FROM freelance_review_events WHERE reviewer_id IS NOT NULL
) historical
JOIN team_members staff ON staff.id = historical.staff_id
WHERE staff.type = 'human' AND staff.status = 'active' AND staff.role IN ('admin','editor')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE FUNCTION notify_creator_space_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_key text;
BEGIN
 SELECT freelancer_profile_id INTO owner_key FROM freelance_submissions WHERE id = NEW.submission_id;
 IF owner_key IS NOT NULL THEN
  PERFORM pg_notify('creator_space_messages', json_build_object('messageId', NEW.id, 'submissionId', NEW.submission_id, 'ownerId', owner_key)::text);
 END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER creator_space_message_insert AFTER INSERT ON freelance_discussion_messages FOR EACH ROW EXECUTE FUNCTION notify_creator_space_message();
