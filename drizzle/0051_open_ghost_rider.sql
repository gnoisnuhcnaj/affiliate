ALTER TABLE "freelance_submissions" ADD COLUMN "paid_at" text;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD COLUMN "paid_by_member_id" text;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD COLUMN "paid_by_name" text;--> statement-breakpoint
ALTER TABLE "freelance_submissions" ADD CONSTRAINT "freelance_submissions_paid_by_member_id_team_members_id_fk" FOREIGN KEY ("paid_by_member_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;