CREATE TABLE "native_resource_ownerships" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"connector_session_id" text NOT NULL,
	"client_session_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"authority_digest" text NOT NULL,
	"ownership_digest" text NOT NULL,
	"ownership_encrypted" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	"created_at" text NOT NULL,
	CONSTRAINT "native_resource_ownership_digest_check" CHECK ("native_resource_ownerships"."authority_digest" ~ '^[a-f0-9]{64}$' and "native_resource_ownerships"."ownership_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "native_resource_ownerships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "native_resource_ownerships" ADD CONSTRAINT "native_resource_ownership_connector_fk" FOREIGN KEY ("workspace_id","connector_session_id") REFERENCES "public"."native_mobile_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "native_resource_ownerships" ADD CONSTRAINT "native_resource_ownership_client_fk" FOREIGN KEY ("workspace_id","client_session_id") REFERENCES "public"."native_mcp_client_sessions"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "native_resource_ownership_client_unique" ON "native_resource_ownerships" USING btree ("workspace_id","client_session_id");--> statement-breakpoint
CREATE POLICY "native_resource_ownership_scope" ON "native_resource_ownerships" AS PERMISSIVE FOR ALL TO public USING ("native_resource_ownerships"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("native_resource_ownerships"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));