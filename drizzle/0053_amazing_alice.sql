ALTER TABLE "freelance_submission_revisions" ALTER COLUMN "completed_on" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ALTER COLUMN "completed_on" DROP NOT NULL;