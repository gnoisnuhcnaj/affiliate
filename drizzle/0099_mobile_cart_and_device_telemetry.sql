ALTER TABLE "accounts" ADD COLUMN "tiktok_cart_status" text DEFAULT 'unreviewed' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "tiktok_cart_reviewed_at" text;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD COLUMN "battery_percent" integer;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD COLUMN "free_storage_mb" integer;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD COLUMN "screen_locked" boolean;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD COLUMN "telemetry_updated_at" text;--> statement-breakpoint
CREATE TABLE "tiktok_cart_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"unggahan_id" text NOT NULL,
	"content_id" text NOT NULL,
	"account_id" text NOT NULL,
	"device_id" text NOT NULL,
	"scheduled_at" text NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"claim_hash" text,
	"fence" integer,
	"execution_state" text,
	"lease_expires_at" text,
	"failure_code" text,
	"failure_message" text,
	"failure_screenshot_key" text,
	"started_at" text,
	"completed_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);--> statement-breakpoint
ALTER TABLE "tiktok_cart_jobs" ADD CONSTRAINT "tiktok_cart_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiktok_cart_jobs" ADD CONSTRAINT "tiktok_cart_jobs_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiktok_cart_jobs" ADD CONSTRAINT "tiktok_cart_jobs_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiktok_cart_jobs" ADD CONSTRAINT "tiktok_cart_jobs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tiktok_cart_jobs_device_schedule_idx" ON "tiktok_cart_jobs" USING btree ("device_id","status","scheduled_at");--> statement-breakpoint
CREATE INDEX "tiktok_cart_jobs_unggahan_idx" ON "tiktok_cart_jobs" USING btree ("unggahan_id");--> statement-breakpoint
CREATE TABLE "mobile_device_execution_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"device_id" text NOT NULL,
	"device_name" text NOT NULL,
	"slot_number" integer,
	"job_kind" text DEFAULT 'content_upload' NOT NULL,
	"target_id" text NOT NULL,
	"content_id" text,
	"content_code" text,
	"platform" text NOT NULL,
	"account_username" text NOT NULL,
	"scheduled_at" text,
	"started_at" text,
	"finished_at" text NOT NULL,
	"duration_ms" integer,
	"outcome" text NOT NULL,
	"result_url" text,
	"failure_code" text,
	"failure_message" text,
	"failure_screenshot_key" text,
	"created_at" text NOT NULL
);--> statement-breakpoint
CREATE INDEX "mobile_exec_logs_device_idx" ON "mobile_device_execution_logs" USING btree ("device_id","created_at");--> statement-breakpoint
CREATE INDEX "mobile_exec_logs_created_idx" ON "mobile_device_execution_logs" USING btree ("created_at");
