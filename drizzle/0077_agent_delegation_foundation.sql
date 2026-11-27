CREATE TABLE "agent_delegation_devices" (
	"workspace_id" text NOT NULL,
	"delegation_id" text NOT NULL,
	"device_id" text NOT NULL,
	CONSTRAINT "agent_delegation_devices_workspace_id_delegation_id_device_id_pk" PRIMARY KEY("workspace_id","delegation_id","device_id")
);
--> statement-breakpoint
ALTER TABLE "agent_delegation_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_delegations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"mapping_id" text NOT NULL,
	"client_id" text NOT NULL,
	"resource" text NOT NULL,
	"scope" text NOT NULL,
	"created_at" text NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	CONSTRAINT "agent_delegation_scope_check" CHECK ("agent_delegations"."scope" = 'devices:read')
);
--> statement-breakpoint
ALTER TABLE "agent_delegations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_delegations_scope_unique" ON "agent_delegations" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "agent_delegation_devices" ADD CONSTRAINT "agent_granted_device_delegation_fk" FOREIGN KEY ("workspace_id","delegation_id") REFERENCES "public"."agent_delegations"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_delegation_devices" ADD CONSTRAINT "agent_granted_device_target_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_delegations" ADD CONSTRAINT "agent_delegations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_delegations" ADD CONSTRAINT "agent_delegation_member_fk" FOREIGN KEY ("workspace_id","identity_id") REFERENCES "public"."workspace_members"("workspace_id","identity_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_delegations" ADD CONSTRAINT "agent_delegation_mapping_fk" FOREIGN KEY ("workspace_id","mapping_id") REFERENCES "public"."workspace_members"("workspace_id","mapping_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "agent_delegation_devices_scope" ON "agent_delegation_devices" AS PERMISSIVE FOR ALL TO public USING ("agent_delegation_devices"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_delegation_devices"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "agent_delegations_scope" ON "agent_delegations" AS PERMISSIVE FOR ALL TO public USING ("agent_delegations"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("agent_delegations"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));