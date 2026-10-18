CREATE TABLE "buffer_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"organization_name" text NOT NULL,
	"owner_account_id" text NOT NULL,
	"credential_encrypted" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "buffer_connections_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "buffer_connection_id" text;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD COLUMN "buffer_connection_id" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "buffer_connection_id" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_buffer_connection_id_buffer_connections_id_fk" FOREIGN KEY ("buffer_connection_id") REFERENCES "public"."buffer_connections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD CONSTRAINT "auto_schedule_stages_buffer_connection_id_buffer_connections_id_fk" FOREIGN KEY ("buffer_connection_id") REFERENCES "public"."buffer_connections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_buffer_connection_id_buffer_connections_id_fk" FOREIGN KEY ("buffer_connection_id") REFERENCES "public"."buffer_connections"("id") ON DELETE restrict ON UPDATE no action;