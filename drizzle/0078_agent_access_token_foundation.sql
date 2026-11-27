CREATE TABLE "agent_access_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	CONSTRAINT "agent_access_hash_check" CHECK ("agent_access_tokens"."token_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "agent_access_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_access_tokens" ADD CONSTRAINT "agent_access_delegation_fk" FOREIGN KEY ("workspace_id","delegation_id") REFERENCES "public"."agent_delegations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_access_token_hash_unique" ON "agent_access_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE POLICY "agent_access_tokens_scope" ON "agent_access_tokens" AS PERMISSIVE FOR ALL TO public USING ("agent_access_tokens"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_access_tokens"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));