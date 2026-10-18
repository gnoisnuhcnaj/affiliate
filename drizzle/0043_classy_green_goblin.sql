ALTER TABLE "unggahan_metrics" ADD COLUMN "provider_metrics" jsonb;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "last_sync_status" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "last_sync_attempt_at" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "last_sync_completed_at" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "last_sync_error" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "sync_token" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "latest_provider_metrics" jsonb;