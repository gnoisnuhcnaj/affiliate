ALTER TABLE "photos" ADD COLUMN "content_code" text;--> statement-breakpoint
-- Data migration: backfill ID Content for existing items — global sequence by
-- upload order, suffix per jenis (S/C/R), matching formatContentCode().
WITH numbered AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY uploaded_at ASC, id ASC) AS n FROM photos
)
UPDATE photos SET content_code =
  lpad(n::text, 3, '0') || '-' ||
  CASE jenis WHEN 'reel' THEN 'R' WHEN 'carousel' THEN 'C' ELSE 'S' END
FROM numbered WHERE photos.id = numbered.id;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_content_code_unique" UNIQUE("content_code");
