CREATE TABLE "creators" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"employment_status" text NOT NULL,
	"date_join" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "creators_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "creator_id" text;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE restrict ON UPDATE no action;