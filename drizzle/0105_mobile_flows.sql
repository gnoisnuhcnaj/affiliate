CREATE TABLE "mobile_flow_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"flow_id" text,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"steps" jsonb NOT NULL,
	"unggahan_id" text,
	"metrics" jsonb,
	"message" text,
	"screenshot_key" text,
	"claim_token_hash" text,
	"actor" text NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	"finished_at" text,
	CONSTRAINT "mobile_flow_runs_mode_check" CHECK ("mobile_flow_runs"."mode" in ('learn', 'test', 'live')),
	CONSTRAINT "mobile_flow_runs_status_check" CHECK ("mobile_flow_runs"."status" in ('queued', 'running', 'passed', 'failed', 'cancelled'))
);--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_flows" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"steps" jsonb NOT NULL,
	"note" text,
	"created_by" text NOT NULL,
	"tested_at" text,
	"activated_at" text,
	"activated_by" text,
	"last_success_at" text,
	"fail_streak" integer DEFAULT 0 NOT NULL,
	"broken_step_id" text,
	"broken_message" text,
	"broken_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "mobile_flows_status_check" CHECK ("mobile_flows"."status" in ('draft', 'active', 'archived'))
);--> statement-breakpoint
ALTER TABLE "mobile_flows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD CONSTRAINT "mobile_flow_runs_flow_id_mobile_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."mobile_flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD CONSTRAINT "mobile_flow_runs_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_flow_runs" ADD CONSTRAINT "mobile_flow_runs_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_flows" ADD CONSTRAINT "mobile_flows_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mobile_flow_runs_device_idx" ON "mobile_flow_runs" USING btree ("workspace_id","device_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_flows_version_unique" ON "mobile_flows" USING btree ("workspace_id","device_id","platform","kind","version");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_flows_active_unique" ON "mobile_flows" USING btree ("workspace_id","device_id","platform","kind") WHERE "mobile_flows"."status" = 'active';--> statement-breakpoint
CREATE POLICY "mobile_flow_runs_scope" ON "mobile_flow_runs" AS PERMISSIVE FOR ALL TO public USING ("mobile_flow_runs"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("mobile_flow_runs"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "mobile_flows_scope" ON "mobile_flows" AS PERMISSIVE FOR ALL TO public USING ("mobile_flows"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("mobile_flows"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));
