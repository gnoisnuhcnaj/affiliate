CREATE TABLE "freelance_discussion_reads" (
	"revision_id" text NOT NULL,
	"viewer_key" text NOT NULL,
	"last_read_ordinal" bigint NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "freelance_discussion_reads_revision_id_viewer_key_pk" PRIMARY KEY("revision_id","viewer_key")
);
--> statement-breakpoint
ALTER TABLE "freelance_discussion_messages" ADD COLUMN "ordinal" bigserial NOT NULL;--> statement-breakpoint
ALTER TABLE "freelance_discussion_reads" ADD CONSTRAINT "freelance_discussion_reads_revision_id_freelance_submission_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."freelance_submission_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "freelance_message_unread_idx" ON "freelance_discussion_messages" USING btree ("source_revision_id","ordinal");--> statement-breakpoint
INSERT INTO app_settings (key, value, updated_at) SELECT 'discussion_unread_baseline', coalesce(max(ordinal), 0)::text, CURRENT_TIMESTAMP::text FROM freelance_discussion_messages ON CONFLICT (key) DO NOTHING;