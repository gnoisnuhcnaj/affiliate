CREATE TABLE "workspace_media" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"object_key" text NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"size" bigint NOT NULL,
	"state" text DEFAULT 'staging' NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "workspace_media_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "workspace_media_kind_check" CHECK ("workspace_media"."kind" in ('photo', 'video')),
	CONSTRAINT "workspace_media_state_check" CHECK ("workspace_media"."state" in ('staging', 'ready', 'unknown', 'archived')),
	CONSTRAINT "workspace_media_size_check" CHECK ("workspace_media"."size" > 0 and "workspace_media"."size" <= 524288000)
);
--> statement-breakpoint
ALTER TABLE "workspace_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_media" ADD CONSTRAINT "workspace_media_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_media_scope_unique" ON "workspace_media" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE POLICY "workspace_settings_scope" ON "workspace_settings" AS PERMISSIVE FOR ALL TO public USING ("workspace_settings"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_settings"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));--> statement-breakpoint
CREATE POLICY "workspace_media_scope" ON "workspace_media" AS PERMISSIVE FOR ALL TO public USING ("workspace_media"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')) WITH CHECK ("workspace_media"."workspace_id" = nullif(current_setting('app.workspace_id', true), ''));