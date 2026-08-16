ALTER TABLE "photos" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "shopee_link" text;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "tiktok_link" text;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;