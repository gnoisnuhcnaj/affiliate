CREATE TABLE "native_operation_consents" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"connector_session_id" text NOT NULL,
	"client_session_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"command_digest" text NOT NULL,
	"authority_digest" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	"created_at" text NOT NULL,
	CONSTRAINT "native_operation_consent_digest_check" CHECK ("native_operation_consents"."command_digest" ~ '^[a-f0-9]{64}$' and "native_operation_consents"."authority_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "native_operation_consents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "native_operation_consents" ADD CONSTRAINT "native_operation_consent_connector_fk" FOREIGN KEY ("workspace_id","connector_session_id") REFERENCES "public"."native_mobile_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_mcp_client_scope_unique" ON "native_mcp_client_sessions" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "native_operation_consents" ADD CONSTRAINT "native_operation_consent_client_fk" FOREIGN KEY ("workspace_id","client_session_id") REFERENCES "public"."native_mcp_client_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_operation_consent_unique" ON "native_operation_consents" USING btree ("workspace_id","client_session_id","operation_id");--> statement-breakpoint
CREATE POLICY "native_operation_consent_scope" ON "native_operation_consents" AS PERMISSIVE FOR ALL TO public USING ("native_operation_consents"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_operation_consents"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));