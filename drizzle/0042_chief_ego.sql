ALTER TABLE "auto_schedule_stages" ADD COLUMN "submitted_at" text;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD COLUMN "submission_snapshot" jsonb;