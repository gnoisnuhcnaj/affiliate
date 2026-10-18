CREATE TABLE "freelance_import_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"submission_id" text NOT NULL,
	"status" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"object_key" text,
	"content_id" text,
	"error" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "freelance_review_events" (
	"id" text PRIMARY KEY NOT NULL,
	"submission_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"decision" text NOT NULL,
	"reason" text,
	"reviewer_id" text,
	"reviewer_name" text NOT NULL,
	"occurred_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "freelance_submission_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"submission_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"drive_url" text NOT NULL,
	"title" text NOT NULL,
	"brand" text NOT NULL,
	"completed_on" text NOT NULL,
	"submitted_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "freelance_submissions" (
	"id" text PRIMARY KEY NOT NULL,
	"freelancer_profile_id" text NOT NULL,
	"creator_id" text NOT NULL,
	"title" text NOT NULL,
	"brand" text NOT NULL,
	"completed_on" text NOT NULL,
	"status" text DEFAULT 'need_review' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"latest_sequence" integer DEFAULT 1 NOT NULL,
	"linked_content_id" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "freelance_submissions_linked_content_id_unique" UNIQUE("linked_content_id")
);
--> statement-breakpoint
CREATE TABLE "freelancer_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"creator_id" text NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "freelancer_profiles_creator_id_unique" UNIQUE("creator_id"),
	CONSTRAINT "freelancer_profiles_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "freelance_import_attempts" ADD CONSTRAINT "freelance_import_attempts_submission_id_freelance_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."freelance_submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_import_attempts" ADD CONSTRAINT "freelance_import_attempts_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_review_events" ADD CONSTRAINT "freelance_review_events_submission_id_freelance_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."freelance_submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_review_events" ADD CONSTRAINT "freelance_review_events_revision_id_freelance_submission_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."freelance_submission_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_review_events" ADD CONSTRAINT "freelance_review_events_reviewer_id_team_members_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_submission_revisions" ADD CONSTRAINT "freelance_submission_revisions_submission_id_freelance_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."freelance_submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD CONSTRAINT "freelance_submissions_freelancer_profile_id_freelancer_profiles_id_fk" FOREIGN KEY ("freelancer_profile_id") REFERENCES "public"."freelancer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD CONSTRAINT "freelance_submissions_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD CONSTRAINT "freelance_submissions_linked_content_id_contents_id_fk" FOREIGN KEY ("linked_content_id") REFERENCES "public"."contents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ADD CONSTRAINT "freelancer_profiles_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "freelance_revision_sequence_unique" ON "freelance_submission_revisions" USING btree ("submission_id","sequence");