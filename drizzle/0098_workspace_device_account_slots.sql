CREATE TABLE "workspace_device_account_slots" (
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"identity_username" text NOT NULL,
	"slot_number" integer NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "workspace_device_account_slots_workspace_id_identity_username_pk" PRIMARY KEY("workspace_id","identity_username"),
	CONSTRAINT "workspace_device_account_slots_slot_check" CHECK ("workspace_device_account_slots"."slot_number" in (1, 2)),
	CONSTRAINT "workspace_device_account_slots_identity_check" CHECK (length(btrim("workspace_device_account_slots"."identity_username")) > 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_device_account_slots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_device_account_slots" ADD CONSTRAINT "workspace_device_slots_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_device_account_slots_device_slot_unique" ON "workspace_device_account_slots" USING btree ("workspace_id","device_id","slot_number");--> statement-breakpoint
CREATE POLICY "workspace_device_account_slots_scope" ON "workspace_device_account_slots" AS PERMISSIVE FOR ALL TO public USING ("workspace_device_account_slots"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_device_account_slots"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));
