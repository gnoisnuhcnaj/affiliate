ALTER TABLE "mobile_flow_runs" ADD COLUMN "content_id" text;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD COLUMN "media_ready_at" text;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD CONSTRAINT "mobile_flow_runs_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE set null ON UPDATE no action;
