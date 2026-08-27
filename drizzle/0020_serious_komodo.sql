UPDATE "team_members" SET "type" = 'human' WHERE "type" = 'staff';--> statement-breakpoint
ALTER TABLE "team_members" ALTER COLUMN "type" SET DEFAULT 'human';
