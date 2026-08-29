CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collection_contents" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "collections" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "content_id" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- ADR-0012: carry surviving tasks over to the Content model. Each old task
-- inherits the first single_photo asset (lowest position) of the collection it
-- was going to spread; if the collection had none, the first asset of any
-- jenis is used. Tasks whose collection was empty stay NULL — they can't
-- build a payload and are never assigned (fetchAndAssignTasks inner-joins
-- contents), which is the same outcome as the old "empty album" skip.
UPDATE "tasks" t
SET "content_id" = COALESCE(
  (
    SELECT cc."content_id" FROM "collection_contents" cc
    INNER JOIN "contents" c ON c."id" = cc."content_id"
    WHERE cc."collection_id" = t."collection_id" AND c."jenis" = 'single_photo'
    ORDER BY cc."position" ASC LIMIT 1
  ),
  (
    SELECT cc."content_id" FROM "collection_contents" cc
    WHERE cc."collection_id" = t."collection_id"
    ORDER BY cc."position" ASC LIMIT 1
  )
);--> statement-breakpoint
DROP TABLE "collection_contents" CASCADE;--> statement-breakpoint
DROP TABLE "collections" CASCADE;--> statement-breakpoint
ALTER TABLE "postings" DROP COLUMN "collection_id";--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "collection_id";--> statement-breakpoint
-- Default agent caption template (editable on the /Content page).
INSERT INTO "app_settings" ("key", "value", "updated_at")
VALUES ('caption_template', 'Cek {produk} di sini: {link}', to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
ON CONFLICT ("key") DO NOTHING;