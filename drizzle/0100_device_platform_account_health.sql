ALTER TABLE "workspace_devices" ADD COLUMN "accounts_check_queued_at" text;--> statement-breakpoint
ALTER TABLE "workspace_devices" ADD COLUMN "accounts_checked_at" text;--> statement-breakpoint
CREATE TABLE "device_platform_states" (
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"platform" text NOT NULL,
	"app_installed" boolean,
	"login_state" text DEFAULT 'unknown' NOT NULL,
	"active_handle" text,
	"status_message" text,
	"checked_at" text,
	"updated_at" text NOT NULL,
	CONSTRAINT "device_platform_states_workspace_id_device_id_platform_pk" PRIMARY KEY("workspace_id","device_id","platform"),
	CONSTRAINT "device_platform_states_platform_check" CHECK ("device_platform_states"."platform" in ('tiktok', 'instagram', 'facebook', 'shopee')),
	CONSTRAINT "device_platform_states_login_state_check" CHECK ("device_platform_states"."login_state" in ('unknown', 'logged_in', 'logged_out', 'app_missing', 'check_failed'))
);--> statement-breakpoint
ALTER TABLE "device_platform_states" ADD CONSTRAINT "device_platform_states_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_platform_states_device_idx" ON "device_platform_states" USING btree ("device_id");--> statement-breakpoint
CREATE TABLE "device_platform_account_slots" (
	"workspace_id" text NOT NULL,
	"device_id" text NOT NULL,
	"platform" text NOT NULL,
	"slot_number" integer NOT NULL,
	"account_id" text NOT NULL,
	"session_status" text DEFAULT 'unchecked' NOT NULL,
	"detected_handle" text,
	"status_message" text,
	"verified_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "device_platform_account_slots_workspace_id_account_id_pk" PRIMARY KEY("workspace_id","account_id"),
	CONSTRAINT "device_platform_account_slots_platform_check" CHECK ("device_platform_account_slots"."platform" in ('tiktok', 'instagram', 'facebook', 'shopee')),
	CONSTRAINT "device_platform_account_slots_slot_check" CHECK ("device_platform_account_slots"."slot_number" in (1, 2)),
	CONSTRAINT "device_platform_account_slots_status_check" CHECK ("device_platform_account_slots"."session_status" in ('unchecked', 'verified', 'logged_out', 'mismatch', 'app_missing', 'error'))
);--> statement-breakpoint
ALTER TABLE "device_platform_account_slots" ADD CONSTRAINT "device_platform_account_slots_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_platform_account_slots" ADD CONSTRAINT "device_platform_account_slots_device_fk" FOREIGN KEY ("workspace_id","device_id") REFERENCES "public"."workspace_devices"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "device_platform_account_slots_slot_unique" ON "device_platform_account_slots" USING btree ("workspace_id","device_id","platform","slot_number");--> statement-breakpoint
CREATE INDEX "device_platform_account_slots_device_idx" ON "device_platform_account_slots" USING btree ("workspace_id","device_id");--> statement-breakpoint
INSERT INTO "device_platform_account_slots" (
	"workspace_id",
	"device_id",
	"platform",
	"slot_number",
	"account_id",
	"session_status",
	"created_at",
	"updated_at"
)
SELECT
	s."workspace_id",
	s."device_id",
	lower(btrim(a."platform")),
	s."slot_number",
	a."id",
	'unchecked',
	s."created_at",
	s."updated_at"
FROM "workspace_device_account_slots" s
INNER JOIN "accounts" a
	ON a."archived_at" IS NULL
	AND a."status" = 'active'
	AND (a."workspace_id" IS NULL OR a."workspace_id" = s."workspace_id")
	AND lower(btrim(a."platform")) IN ('tiktok', 'instagram', 'facebook', 'shopee')
	AND ltrim(lower(btrim(a."username")), '@') = s."identity_username"
ORDER BY a."created_at" ASC, a."id" ASC
ON CONFLICT DO NOTHING;
