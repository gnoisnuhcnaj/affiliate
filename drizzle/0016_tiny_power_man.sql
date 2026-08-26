CREATE TABLE "photo_products" (
	"id" text PRIMARY KEY NOT NULL,
	"photo_id" text NOT NULL,
	"product_id" text,
	"position" integer DEFAULT 1 NOT NULL,
	"product_name" text NOT NULL,
	"brand" text NOT NULL,
	"shopee_link" text NOT NULL,
	"tiktok_link" text,
	"affiliate_link" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photos" DROP CONSTRAINT "photos_product_id_products_id_fk";
--> statement-breakpoint
ALTER TABLE "photo_products" ADD CONSTRAINT "photo_products_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_products" ADD CONSTRAINT "photo_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_products_photo_position_idx" ON "photo_products" USING btree ("photo_id","position");--> statement-breakpoint
-- Backfill ADR-0008: every product-linked photo becomes ONE join row at
-- position 1 (primary). affiliate_link mirrors shopee_link, exactly what
-- productLinkSnapshot used to write onto the photo columns.
INSERT INTO "photo_products" ("id", "photo_id", "product_id", "position", "product_name", "brand", "shopee_link", "tiktok_link", "affiliate_link", "created_at")
SELECT
	gen_random_uuid()::text,
	p."id",
	p."product_id",
	1,
	p."product_name",
	p."brand",
	p."shopee_link",
	p."tiktok_link",
	p."shopee_link",
	p."uploaded_at"
FROM "photos" AS p
WHERE p."product_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "affiliate_link";--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "product_name";--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "brand";--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "product_id";--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "shopee_link";--> statement-breakpoint
ALTER TABLE "photos" DROP COLUMN "tiktok_link";