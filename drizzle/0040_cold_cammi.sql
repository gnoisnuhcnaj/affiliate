-- Refuse conflicting history without deleting or merging publication records.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "unggahans"
    GROUP BY "content_id", "platform"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Unggahan duplikat: jalankan preflight report-only, backup, lalu tinjau koreksi sebelum migration 0040';
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "unggahans_content_platform_unique" ON "unggahans" USING btree ("content_id","platform");