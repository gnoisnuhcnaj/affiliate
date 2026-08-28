ALTER TABLE "team_members" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "role" text DEFAULT 'viewer' NOT NULL;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_username_unique" UNIQUE("username");