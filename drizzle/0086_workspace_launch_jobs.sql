CREATE TABLE "workspace_launch_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"device_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"bridge_generation" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"fence" integer,
	"claim_hash" text,
	"created_at" text NOT NULL,
	CONSTRAINT "workspace_launch_status_check" CHECK ("workspace_launch_jobs"."status" in ('queued', 'claimed', 'dispatch_authorized', 'foreground_verified', 'foreground_unverified', 'cancelled', 'unknown')),
	CONSTRAINT "workspace_launch_claim_check" CHECK (("workspace_launch_jobs"."claim_hash" is null and "workspace_launch_jobs"."fence" is null and "workspace_launch_jobs"."status" in ('queued', 'cancelled')) or ("workspace_launch_jobs"."claim_hash" is not null and "workspace_launch_jobs"."claim_hash" ~ '^[a-f0-9]{64}$' and "workspace_launch_jobs"."fence" is not null and "workspace_launch_jobs"."fence" > 0 and "workspace_launch_jobs"."status" <> 'queued')),
	CONSTRAINT "workspace_launch_operation_check" CHECK ("workspace_launch_jobs"."operation_id" ~ '^[A-Za-z0-9_-]{1,100}$' and "workspace_launch_jobs"."bridge_generation" > 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_launch_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_launch_jobs" ADD CONSTRAINT "workspace_launch_approved_device_fk" FOREIGN KEY ("workspace_id","delegation_id","device_id") REFERENCES "public"."agent_delegation_devices"("workspace_id","delegation_id","device_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_launch_one_per_grant" ON "workspace_launch_jobs" USING btree ("workspace_id","delegation_id");--> statement-breakpoint
CREATE POLICY "workspace_launch_jobs_scope" ON "workspace_launch_jobs" AS PERMISSIVE FOR ALL TO public USING ("workspace_launch_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_launch_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));