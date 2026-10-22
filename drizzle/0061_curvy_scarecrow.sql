CREATE TABLE "media_registration_operations" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"content_id" text NOT NULL,
	"content_code" text NOT NULL,
	"status" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"error" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "media_registration_operations_content_id_unique" UNIQUE("content_id"),
	CONSTRAINT "media_registration_operations_content_code_unique" UNIQUE("content_code")
);
--> statement-breakpoint
CREATE TABLE "staged_media_uploads" (
	"key" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"upload_id" text,
	"status" text NOT NULL,
	"operation_id" text,
	"metadata" jsonb NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "content_code_number_seq";
--> statement-breakpoint
SELECT setval('content_code_number_seq', greatest(coalesce((SELECT max(cast(split_part(content_code, '-', 1) AS bigint)) FROM contents WHERE content_code ~ '^[0-9]+-[SCR]$'), 0), 1), EXISTS(SELECT 1 FROM contents WHERE content_code ~ '^[0-9]+-[SCR]$'));