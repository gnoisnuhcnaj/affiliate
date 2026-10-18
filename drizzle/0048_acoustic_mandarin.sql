CREATE TABLE "freelance_discussion_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"submission_id" text NOT NULL,
	"source_revision_id" text NOT NULL,
	"author_kind" text NOT NULL,
	"staff_id" text,
	"freelancer_id" text,
	"author_key" text NOT NULL,
	"author_name" text NOT NULL,
	"request_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "freelance_message_author_check" CHECK (("freelance_discussion_messages"."author_kind" = 'staff' AND "freelance_discussion_messages"."staff_id" IS NOT NULL AND "freelance_discussion_messages"."freelancer_id" IS NULL) OR ("freelance_discussion_messages"."author_kind" = 'freelancer' AND "freelance_discussion_messages"."freelancer_id" IS NOT NULL AND "freelance_discussion_messages"."staff_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "freelance_discussion_messages" ADD CONSTRAINT "freelance_discussion_messages_submission_id_freelance_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."freelance_submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_discussion_messages" ADD CONSTRAINT "freelance_discussion_messages_source_revision_id_freelance_submission_revisions_id_fk" FOREIGN KEY ("source_revision_id") REFERENCES "public"."freelance_submission_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_discussion_messages" ADD CONSTRAINT "freelance_discussion_messages_staff_id_team_members_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_discussion_messages" ADD CONSTRAINT "freelance_discussion_messages_freelancer_id_freelancer_profiles_id_fk" FOREIGN KEY ("freelancer_id") REFERENCES "public"."freelancer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "freelance_message_request_unique" ON "freelance_discussion_messages" USING btree ("submission_id","author_key","request_id");--> statement-breakpoint
CREATE INDEX "freelance_message_timeline_idx" ON "freelance_discussion_messages" USING btree ("submission_id","created_at","id");