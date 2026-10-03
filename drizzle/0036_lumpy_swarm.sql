CREATE TABLE "unggahan_cart_products" (
	"id" text PRIMARY KEY NOT NULL,
	"unggahan_id" text NOT NULL,
	"product_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unggahan_cart_products" ADD CONSTRAINT "unggahan_cart_products_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unggahan_cart_products" ADD CONSTRAINT "unggahan_cart_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unggahan_cart_products_unggahan_idx" ON "unggahan_cart_products" USING btree ("unggahan_id");