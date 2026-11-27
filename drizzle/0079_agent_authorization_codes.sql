CREATE TABLE "agent_authorization_codes" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"resource" text NOT NULL,
	"code_challenge" text NOT NULL,
	"expires_at" text NOT NULL,
	"consumed_at" text,
	CONSTRAINT "agent_code_hash_check" CHECK ("agent_authorization_codes"."code_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "agent_authorization_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_authorization_codes" ADD CONSTRAINT "agent_code_delegation_fk" FOREIGN KEY ("workspace_id","delegation_id") REFERENCES "public"."agent_delegations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_authorization_code_hash_unique" ON "agent_authorization_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE POLICY "agent_authorization_codes_scope" ON "agent_authorization_codes" AS PERMISSIVE FOR ALL TO public USING ("agent_authorization_codes"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_authorization_codes"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));