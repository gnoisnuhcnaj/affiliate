UPDATE "accounts" SET "handled_by" = 'human' WHERE "handled_by" IS NULL OR "handled_by" = 'staff';--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "handled_by" SET DEFAULT 'human';--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "handled_by" SET NOT NULL;
