CREATE SEQUENCE "freelancer_number_seq";--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ADD COLUMN "freelancer_number" integer;--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ADD COLUMN "submission_counter" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
WITH numbered AS (SELECT id, row_number() OVER (ORDER BY created_at, id)::integer AS number FROM freelancer_profiles)
UPDATE freelancer_profiles p SET freelancer_number = numbered.number FROM numbered WHERE p.id = numbered.id;--> statement-breakpoint
SELECT setval('freelancer_number_seq', GREATEST(COALESCE((SELECT max(freelancer_number) FROM freelancer_profiles), 0), 1), EXISTS(SELECT 1 FROM freelancer_profiles));--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ALTER COLUMN "freelancer_number" SET DEFAULT nextval('freelancer_number_seq');--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ALTER COLUMN "freelancer_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "freelancer_profiles" ADD CONSTRAINT "freelancer_profiles_freelancer_number_unique" UNIQUE("freelancer_number");--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD COLUMN "submission_number" integer;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD COLUMN "submission_code" text;--> statement-breakpoint
WITH numbered AS (SELECT id, row_number() OVER (PARTITION BY freelancer_profile_id ORDER BY created_at, id)::integer AS number FROM freelance_submissions)
UPDATE freelance_submissions s SET submission_number = numbered.number FROM numbered WHERE s.id = numbered.id;--> statement-breakpoint
UPDATE freelance_submissions s SET submission_code = 'FR-' || CASE WHEN p.freelancer_number < 1000 THEN lpad(p.freelancer_number::text, 3, '0') ELSE p.freelancer_number::text END || '-' || CASE WHEN s.submission_number < 10000 THEN lpad(s.submission_number::text, 4, '0') ELSE s.submission_number::text END FROM freelancer_profiles p WHERE p.id = s.freelancer_profile_id;--> statement-breakpoint
UPDATE freelancer_profiles p SET submission_counter = COALESCE((SELECT max(s.submission_number) FROM freelance_submissions s WHERE s.freelancer_profile_id = p.id), 0);--> statement-breakpoint
ALTER TABLE "freelance_submissions" ALTER COLUMN "submission_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ALTER COLUMN "submission_code" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "freelance_owner_submission_number_unique" ON "freelance_submissions" USING btree ("freelancer_profile_id","submission_number");--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD CONSTRAINT "freelance_submissions_submission_code_unique" UNIQUE("submission_code");
