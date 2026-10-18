ALTER TABLE "accounts" ADD COLUMN "engine_native_account_id" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "engine_identity_confirmed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD COLUMN "provider_account_id" text;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD COLUMN "provider_organization_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "provider_post_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "provider_account_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "provider_organization_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "native_post_id" text;