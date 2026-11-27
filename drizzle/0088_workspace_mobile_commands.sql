CREATE TABLE "workspace_mobile_commands" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"device_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"bridge_generation" integer NOT NULL,
	"tool" text NOT NULL,
	"digest" text NOT NULL,
	"arguments_encrypted" text NOT NULL,
	"expires_at" text NOT NULL,
	CONSTRAINT "workspace_mobile_operation_check" CHECK ("workspace_mobile_commands"."operation_id" ~ '^[A-Za-z0-9_-]{1,100}$' and "workspace_mobile_commands"."digest" ~ '^[a-f0-9]{64}$' and "workspace_mobile_commands"."bridge_generation" > 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_mobile_commands" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_mobile_commands" ADD CONSTRAINT "workspace_mobile_approved_device_fk" FOREIGN KEY ("workspace_id","delegation_id","device_id") REFERENCES "public"."agent_delegation_devices"("workspace_id","delegation_id","device_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_mobile_operation_unique" ON "workspace_mobile_commands" USING btree ("workspace_id","delegation_id","operation_id");--> statement-breakpoint
CREATE POLICY "workspace_mobile_commands_scope" ON "workspace_mobile_commands" AS PERMISSIVE FOR ALL TO public USING ("workspace_mobile_commands"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_mobile_commands"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));