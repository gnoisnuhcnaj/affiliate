CREATE TABLE "workspace_bridges" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"host_id" text NOT NULL,
	"generation" integer DEFAULT 1 NOT NULL,
	"revoked_at" text,
	"last_seen_at" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_bridges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_device_bindings" (
	"workspace_id" text NOT NULL,
	"account_id" text NOT NULL,
	"device_id" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "workspace_device_bindings_workspace_id_account_id_pk" PRIMARY KEY("workspace_id","account_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_device_bindings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_device_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"account_id" text NOT NULL,
	"binding_revision" integer NOT NULL,
	"bridge_generation" integer NOT NULL,
	"expected_username" text NOT NULL,
	"platform" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"fence" integer,
	"claim_hash" text,
	"result_hash" text,
	"observed_username" text,
	"created_at" text NOT NULL,
	"finished_at" text,
	CONSTRAINT "workspace_jobs_status_check" CHECK ("workspace_device_jobs"."status" in ('queued', 'running', 'matched', 'mismatch', 'needs_action', 'unknown', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "workspace_device_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_devices" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"bridge_id" text NOT NULL,
	"serial" text NOT NULL,
	"name" text NOT NULL,
	"state" text DEFAULT 'offline' NOT NULL,
	"last_seen_at" text,
	"fence" integer DEFAULT 0 NOT NULL,
	"active_job_id" text,
	"lease_expires_at" text,
	CONSTRAINT "workspace_devices_state_check" CHECK ("workspace_devices"."state" in ('device', 'offline', 'unauthorized'))
);
--> statement-breakpoint
ALTER TABLE "workspace_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_bridges_scope_unique" ON "workspace_bridges" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_devices_scope_unique" ON "workspace_devices" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "workspace_bridges" ADD CONSTRAINT "workspace_bridges_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_device_bindings" ADD CONSTRAINT "workspace_binding_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_device_bindings" ADD CONSTRAINT "workspace_binding_account_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_device_jobs" ADD CONSTRAINT "workspace_jobs_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_device_jobs" ADD CONSTRAINT "workspace_jobs_account_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."accounts"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD CONSTRAINT "workspace_devices_bridge_fk" FOREIGN KEY ("workspace_id","bridge_id") REFERENCES "public"."workspace_bridges"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_bridges_host_unique" ON "workspace_bridges" USING btree ("host_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_devices_bridge_serial_unique" ON "workspace_devices" USING btree ("bridge_id","serial");--> statement-breakpoint
CREATE POLICY "workspace_bridges_scope" ON "workspace_bridges" AS PERMISSIVE FOR ALL TO public USING ("workspace_bridges"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_bridges"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "workspace_device_bindings_scope" ON "workspace_device_bindings" AS PERMISSIVE FOR ALL TO public USING ("workspace_device_bindings"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_device_bindings"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "workspace_device_jobs_scope" ON "workspace_device_jobs" AS PERMISSIVE FOR ALL TO public USING ("workspace_device_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_device_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "workspace_devices_scope" ON "workspace_devices" AS PERMISSIVE FOR ALL TO public USING ("workspace_devices"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_devices"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));