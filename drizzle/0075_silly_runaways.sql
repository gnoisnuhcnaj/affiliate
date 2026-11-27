ALTER TABLE "workspace_bridges" ADD COLUMN "credential_hash" text;--> statement-breakpoint
ALTER TABLE "workspace_bridges" ADD COLUMN "pairing_hash" text;--> statement-breakpoint
ALTER TABLE "workspace_bridges" ADD COLUMN "pairing_expires_at" text;