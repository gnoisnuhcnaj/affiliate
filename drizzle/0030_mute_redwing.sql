CREATE TABLE "auto_schedule_queue" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"caption" text NOT NULL,
	"product_ids" text DEFAULT '[]' NOT NULL,
	"scheduled_for" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"external_post_id" text,
	"published_url" text,
	"failure_reason" text,
	"unggahan_id" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "postnify_integration_id" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "postnify_status" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "postnify_checked_at" text;--> statement-breakpoint
ALTER TABLE "auto_schedule_queue" ADD CONSTRAINT "auto_schedule_queue_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_queue" ADD CONSTRAINT "auto_schedule_queue_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_queue" ADD CONSTRAINT "auto_schedule_queue_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auto_schedule_queue_status_idx" ON "auto_schedule_queue" USING btree ("status");--> statement-breakpoint
CREATE INDEX "auto_schedule_queue_content_idx" ON "auto_schedule_queue" USING btree ("content_id");