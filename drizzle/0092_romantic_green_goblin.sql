CREATE TABLE "native_mobile_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"session_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"digest" text NOT NULL,
	"command_encrypted" text NOT NULL,
	"authority_encrypted" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"claim_hash" text,
	"lease_expires_at" text,
	"result_digest" text,
	"result_encrypted" text,
	"expires_at" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "native_mobile_job_digest_check" CHECK ("native_mobile_jobs"."digest" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "native_mobile_job_state_check" CHECK ("native_mobile_jobs"."status" in ('queued','claimed','dispatch_authorized','completed','failed','cancelled','unknown')),
	CONSTRAINT "native_mobile_job_claim_check" CHECK (("native_mobile_jobs"."claim_hash" is null and "native_mobile_jobs"."lease_expires_at" is null and "native_mobile_jobs"."status" in ('queued','cancelled')) or ("native_mobile_jobs"."claim_hash" is not null and "native_mobile_jobs"."claim_hash" ~ '^[a-f0-9]{64}$' and "native_mobile_jobs"."lease_expires_at" is not null and "native_mobile_jobs"."status" <> 'queued'))
);
--> statement-breakpoint
ALTER TABLE "native_mobile_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "native_mobile_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"bridge_id" text NOT NULL,
	"generation" integer NOT NULL,
	"catalog_digest" text NOT NULL,
	"catalog_encrypted" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	"created_at" text NOT NULL,
	CONSTRAINT "native_mobile_session_binding_check" CHECK ("native_mobile_sessions"."generation" > 0 and "native_mobile_sessions"."catalog_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "native_mobile_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "native_mobile_session_scope_unique" ON "native_mobile_sessions" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "native_mobile_jobs" ADD CONSTRAINT "native_mobile_job_session_fk" FOREIGN KEY ("workspace_id","session_id") REFERENCES "public"."native_mobile_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "native_mobile_sessions" ADD CONSTRAINT "native_mobile_session_bridge_fk" FOREIGN KEY ("workspace_id","bridge_id") REFERENCES "public"."workspace_bridges"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_mobile_operation_unique" ON "native_mobile_jobs" USING btree ("workspace_id","session_id","operation_id");--> statement-breakpoint
CREATE POLICY "native_mobile_job_scope" ON "native_mobile_jobs" AS PERMISSIVE FOR ALL TO public USING ("native_mobile_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_mobile_jobs"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "native_mobile_session_scope" ON "native_mobile_sessions" AS PERMISSIVE FOR ALL TO public USING ("native_mobile_sessions"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_mobile_sessions"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));