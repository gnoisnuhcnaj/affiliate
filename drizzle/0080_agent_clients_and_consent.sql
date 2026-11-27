CREATE TABLE "agent_clients" (
	"workspace_id" text NOT NULL,
	"id" text NOT NULL,
	"name" text NOT NULL,
	"redirect_uris" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "agent_clients_workspace_id_id_pk" PRIMARY KEY("workspace_id","id")
);
--> statement-breakpoint
ALTER TABLE "agent_clients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_consent_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"mapping_id" text NOT NULL,
	"payload_encrypted" text NOT NULL,
	"confirmation_hash" text NOT NULL,
	"expires_at" text NOT NULL,
	"decided_at" text,
	"decision" text,
	CONSTRAINT "agent_consent_decision_check" CHECK (("agent_consent_requests"."decision" is null and "agent_consent_requests"."decided_at" is null) or ("agent_consent_requests"."decision" in ('approved','denied') and "agent_consent_requests"."decided_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "agent_consent_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_clients" ADD CONSTRAINT "agent_clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_consent_requests" ADD CONSTRAINT "agent_consent_client_fk" FOREIGN KEY ("workspace_id","client_id") REFERENCES "public"."agent_clients"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_consent_requests" ADD CONSTRAINT "agent_consent_member_fk" FOREIGN KEY ("workspace_id","identity_id") REFERENCES "public"."workspace_members"("workspace_id","identity_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_consent_requests" ADD CONSTRAINT "agent_consent_mapping_fk" FOREIGN KEY ("workspace_id","mapping_id") REFERENCES "public"."workspace_members"("workspace_id","mapping_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "agent_clients_scope" ON "agent_clients" AS PERMISSIVE FOR ALL TO public USING ("agent_clients"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_clients"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "agent_consent_requests_scope" ON "agent_consent_requests" AS PERMISSIVE FOR ALL TO public USING ("agent_consent_requests"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_consent_requests"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));