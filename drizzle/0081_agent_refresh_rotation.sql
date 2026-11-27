CREATE TABLE "agent_refresh_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"family_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"consumed_at" text
);
--> statement-breakpoint
ALTER TABLE "agent_refresh_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_token_families" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text
);
--> statement-breakpoint
ALTER TABLE "agent_token_families" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_access_tokens" ADD COLUMN "family_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_family_scope_unique" ON "agent_token_families" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "agent_refresh_tokens" ADD CONSTRAINT "agent_refresh_family_fk" FOREIGN KEY ("workspace_id","family_id") REFERENCES "public"."agent_token_families"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_token_families" ADD CONSTRAINT "agent_family_grant_fk" FOREIGN KEY ("workspace_id","delegation_id") REFERENCES "public"."agent_delegations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_refresh_hash_unique" ON "agent_refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "agent_access_tokens" ADD CONSTRAINT "agent_access_family_fk" FOREIGN KEY ("workspace_id","family_id") REFERENCES "public"."agent_token_families"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "agent_refresh_tokens_scope" ON "agent_refresh_tokens" AS PERMISSIVE FOR ALL TO public USING ("agent_refresh_tokens"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_refresh_tokens"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "agent_token_families_scope" ON "agent_token_families" AS PERMISSIVE FOR ALL TO public USING ("agent_token_families"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_token_families"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));