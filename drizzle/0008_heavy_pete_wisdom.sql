CREATE TABLE "product_photos" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"filename" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_photos" ADD CONSTRAINT "product_photos_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_photos_product_position_idx" ON "product_photos" USING btree ("product_id","position");