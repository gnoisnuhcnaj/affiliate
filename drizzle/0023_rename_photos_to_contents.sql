-- Rename photos → contents (align implementation with the domain term
-- "Content", ADR-0007 revision 2026-08-28). Pure ALTER RENAME — data is kept.
-- Constraint names below use the ORIGINAL names as they exist in the DB
-- (renaming a table does not rename its constraints).
ALTER TABLE "photos" RENAME TO "contents";--> statement-breakpoint
ALTER TABLE "photo_products" RENAME TO "content_products";--> statement-breakpoint
ALTER TABLE "photo_slides" RENAME TO "content_slides";--> statement-breakpoint
ALTER TABLE "collection_photos" RENAME TO "collection_contents";--> statement-breakpoint
-- Column renames (photo_id → content_id)
ALTER TABLE "content_products" RENAME COLUMN "photo_id" TO "content_id";--> statement-breakpoint
ALTER TABLE "content_slides" RENAME COLUMN "photo_id" TO "content_id";--> statement-breakpoint
ALTER TABLE "collection_contents" RENAME COLUMN "photo_id" TO "content_id";--> statement-breakpoint
ALTER TABLE "unggahans" RENAME COLUMN "photo_id" TO "content_id";--> statement-breakpoint
-- Foreign keys: drop with ORIGINAL constraint names, re-add with new names
ALTER TABLE "content_products" DROP CONSTRAINT "photo_products_photo_id_photos_id_fk";--> statement-breakpoint
ALTER TABLE "content_products" ADD CONSTRAINT "content_products_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE CASCADE ON UPDATE NO ACTION;--> statement-breakpoint
ALTER TABLE "content_slides" DROP CONSTRAINT "photo_slides_photo_id_photos_id_fk";--> statement-breakpoint
ALTER TABLE "content_slides" ADD CONSTRAINT "content_slides_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE CASCADE ON UPDATE NO ACTION;--> statement-breakpoint
ALTER TABLE "collection_contents" DROP CONSTRAINT "collection_photos_photo_id_photos_id_fk";--> statement-breakpoint
ALTER TABLE "collection_contents" ADD CONSTRAINT "collection_contents_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE CASCADE ON UPDATE NO ACTION;--> statement-breakpoint
ALTER TABLE "unggahans" DROP CONSTRAINT "unggahans_photo_id_photos_id_fk";--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;--> statement-breakpoint
-- Composite primary key of the join table follows the column rename
ALTER TABLE "collection_contents" DROP CONSTRAINT "collection_photos_collection_id_photo_id_pk";--> statement-breakpoint
ALTER TABLE "collection_contents" ADD CONSTRAINT "collection_contents_collection_id_content_id_pk" PRIMARY KEY("collection_id", "content_id");--> statement-breakpoint
-- Indexes follow the new table/column names
DROP INDEX "photo_products_photo_position_idx";--> statement-breakpoint
CREATE INDEX "content_products_content_position_idx" ON "content_products" USING btree ("content_id","position");--> statement-breakpoint
DROP INDEX "photo_slides_photo_position_idx";--> statement-breakpoint
CREATE INDEX "content_slides_content_position_idx" ON "content_slides" USING btree ("content_id","position");--> statement-breakpoint
-- Drop the write-only legacy note column (no UI renders it)
ALTER TABLE "contents" DROP COLUMN "comment";
