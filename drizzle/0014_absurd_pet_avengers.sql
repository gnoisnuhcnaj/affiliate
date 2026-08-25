-- Unify library: photos becomes THE asset library (ADR-0007).
-- Generated DDL reordered by hand + inline data migration (house pattern,
-- see 0007_wet_stellaris.sql): every legacy `contents` row becomes a photos
-- row REUSING ITS id verbatim, so `unggahans.content_id` values stay valid
-- after a pure column rename — no pointer remap needed.
CREATE TABLE "photo_slides" (
	"id" text PRIMARY KEY NOT NULL,
	"photo_id" text NOT NULL,
	"filename" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "jenis" text DEFAULT 'single_photo' NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "judul" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "video_filename" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "gdrive_link" text;--> statement-breakpoint
ALTER TABLE "photo_slides" ADD CONSTRAINT "photo_slides_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_slides_photo_position_idx" ON "photo_slides" USING btree ("photo_id","position");--> statement-breakpoint
-- Data migration: contents -> photos (id reused verbatim; an id collision with
-- an existing photo fails loudly here rather than dangling later).
-- filename: single_photo -> photo_filename; carousel -> first slide (cover),
-- falling back to photo_filename then ''; reel -> '' (media lives in video_filename).
INSERT INTO "photos" ("id", "filename", "jenis", "judul", "video_filename", "gdrive_link", "affiliate_link", "product_name", "brand", "pic_name", "uploaded_at")
SELECT
	c."id",
	CASE c."type"
		WHEN 'reel' THEN ''
		ELSE COALESCE((
			SELECT cp."filename" FROM "content_photos" cp
			WHERE cp."content_id" = c."id"
			ORDER BY cp."position" ASC LIMIT 1
		), COALESCE(c."photo_filename", ''))
	END,
	c."type",
	c."name",
	CASE WHEN c."type" = 'reel' THEN c."video_filename" ELSE NULL END,
	c."gdrive_link",
	'',
	'',
	'',
	COALESCE(tm."name", ''),
	c."created_at"
FROM "contents" c
LEFT JOIN "team_members" tm ON tm."id" = c."pic_id";--> statement-breakpoint
-- Data migration: carousel slides 2..N keep their original positions (cover = slide 1 lives in photos.filename).
INSERT INTO "photo_slides" ("id", "photo_id", "filename", "position", "created_at")
SELECT
	'sl_' || cp."id",
	cp."content_id",
	cp."filename",
	cp."position",
	cp."created_at"
FROM "content_photos" cp
JOIN "contents" c ON c."id" = cp."content_id"
WHERE c."type" = 'carousel' AND cp."position" > 1;--> statement-breakpoint
-- Data migration: the deterministically-first featured product becomes the
-- linked product (with ADR-0001 link snapshot); extras are appended to comment.
UPDATE "photos" p SET
	"product_id" = prod."id",
	"product_name" = prod."name",
	"brand" = prod."brand",
	"shopee_link" = prod."shopee_link",
	"tiktok_link" = prod."tiktok_link",
	"affiliate_link" = prod."shopee_link"
FROM "products" prod
WHERE prod."id" = (
	SELECT MIN(cp."product_id") FROM "content_products" cp WHERE cp."content_id" = p."id"
);--> statement-breakpoint
UPDATE "photos" p SET "comment" =
	'Juga menampilkan produk: ' || (
		SELECT string_agg(prod."name" || ' (' || prod."brand" || ')', ', ' ORDER BY prod."id")
		FROM "content_products" cp
		JOIN "products" prod ON prod."id" = cp."product_id"
		WHERE cp."content_id" = p."id"
			AND cp."product_id" <> (SELECT MIN(cp2."product_id") FROM "content_products" cp2 WHERE cp2."content_id" = p."id")
	)
WHERE EXISTS (SELECT 1 FROM "content_products" cp WHERE cp."content_id" = p."id");--> statement-breakpoint
-- Unggahan re-point: values survive untouched under the new name.
ALTER TABLE "unggahans" DROP CONSTRAINT "unggahans_content_id_contents_id_fk";--> statement-breakpoint
ALTER TABLE "unggahans" RENAME COLUMN "content_id" TO "photo_id";--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
DROP TABLE "content_products" CASCADE;--> statement-breakpoint
DROP TABLE "content_photos" CASCADE;--> statement-breakpoint
DROP TABLE "contents" CASCADE;
