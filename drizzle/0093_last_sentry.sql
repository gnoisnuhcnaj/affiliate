CREATE TABLE "native_mcp_client_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"connector_session_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"access_token_hash" text NOT NULL,
	"handle_hash" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	"created_at" text NOT NULL,
	CONSTRAINT "native_mcp_client_hash_check" CHECK ("native_mcp_client_sessions"."access_token_hash" ~ '^[a-f0-9]{64}$' and "native_mcp_client_sessions"."handle_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "native_mcp_client_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "native_mcp_client_sessions" ADD CONSTRAINT "native_mcp_client_connector_fk" FOREIGN KEY ("workspace_id","connector_session_id") REFERENCES "public"."native_mobile_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "native_mcp_client_sessions" ADD CONSTRAINT "native_mcp_client_grant_fk" FOREIGN KEY ("workspace_id","delegation_id") REFERENCES "public"."agent_delegations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_mcp_client_handle_unique" ON "native_mcp_client_sessions" USING btree ("handle_hash");--> statement-breakpoint
CREATE POLICY "native_mcp_client_scope" ON "native_mcp_client_sessions" AS PERMISSIVE FOR ALL TO public USING ("native_mcp_client_sessions"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_mcp_client_sessions"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));