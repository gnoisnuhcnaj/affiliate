ALTER TABLE "accounts" ADD COLUMN "commission_verified" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "ktp_name" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "ktp_number" text;