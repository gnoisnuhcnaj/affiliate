CREATE TABLE "publication_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"queue_id" text NOT NULL,
	"kind" text NOT NULL,
	"attempt_number" integer NOT NULL,
	"failure_code" text,
	"failure_message" text,
	"failed_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "method" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "comment_text" text;--> statement-breakpoint
ALTER TABLE "publication_attempts" ADD CONSTRAINT "publication_attempts_queue_id_auto_schedule_queue_id_fk" FOREIGN KEY ("queue_id") REFERENCES "public"."auto_schedule_queue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publication_attempts_queue_idx" ON "publication_attempts" USING btree ("queue_id","failed_at");