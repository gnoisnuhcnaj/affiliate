CREATE TABLE "native_operation_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_session_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"admission_digest" text NOT NULL,
	"admission_encrypted" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"consent_id" text,
	"expires_at" text NOT NULL,
	"decided_at" text,
	"created_at" text NOT NULL,
	CONSTRAINT "native_operation_request_digest_check" CHECK ("native_operation_requests"."admission_digest" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "native_operation_request_state_check" CHECK ("native_operation_requests"."status" in ('pending','approved','denied','revoked'))
);
--> statement-breakpoint
ALTER TABLE "native_operation_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "native_operation_requests" ADD CONSTRAINT "native_operation_requests_consent_id_native_operation_consents_id_fk" FOREIGN KEY ("consent_id") REFERENCES "public"."native_operation_consents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "native_operation_requests" ADD CONSTRAINT "native_operation_request_client_fk" FOREIGN KEY ("workspace_id","client_session_id") REFERENCES "public"."native_mcp_client_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_operation_request_unique" ON "native_operation_requests" USING btree ("workspace_id","client_session_id","operation_id");--> statement-breakpoint
CREATE POLICY "native_operation_request_scope" ON "native_operation_requests" AS PERMISSIVE FOR ALL TO public USING ("native_operation_requests"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_operation_requests"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));