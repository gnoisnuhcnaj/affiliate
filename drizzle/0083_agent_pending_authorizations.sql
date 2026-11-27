CREATE TABLE "agent_pending_authorizations" (
	"handle_hash" text PRIMARY KEY NOT NULL,
	"payload_encrypted" text NOT NULL,
	"expires_at" text NOT NULL,
	CONSTRAINT "agent_pending_hash_check" CHECK ("agent_pending_authorizations"."handle_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "agent_pending_authorizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "agent_pending_expiry_idx" ON "agent_pending_authorizations" USING btree ("expires_at");--> statement-breakpoint
CREATE POLICY "agent_pending_handle_scope" ON "agent_pending_authorizations" AS PERMISSIVE FOR ALL TO public USING ("agent_pending_authorizations"."handle_hash" = nullif(current_setting('app.agent_pending_hash', true), '')) WITH CHECK ("agent_pending_authorizations"."handle_hash" = nullif(current_setting('app.agent_pending_hash', true), ''));