CREATE TABLE "affiliate_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"platform" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_affiliate_links" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"affiliate_account_id" text NOT NULL,
	"platform" text NOT NULL,
	"link" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_affiliate_links" ADD CONSTRAINT "product_affiliate_links_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_affiliate_links" ADD CONSTRAINT "product_affiliate_links_affiliate_account_id_affiliate_accounts_id_fk" FOREIGN KEY ("affiliate_account_id") REFERENCES "public"."affiliate_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "affiliate_accounts_name_platform_idx" ON "affiliate_accounts" USING btree ("name","platform");--> statement-breakpoint
CREATE UNIQUE INDEX "product_affiliate_links_product_platform_idx" ON "product_affiliate_links" USING btree ("product_id","platform");--> statement-breakpoint
-- Data migration: products.shopee_link / tiktok_link were affiliate links
-- under the old model. Move them into product_affiliate_links under the
-- "LivouGroup Default" placeholder accounts, then clear the columns so they
-- can be refilled with true direct catalog links by the team (ADR-0003).
INSERT INTO "affiliate_accounts" ("id", "name", "platform", "status", "created_at")
VALUES ('affiliate_livougroup_default_shopee', 'LivouGroup Default', 'shopee', 'active', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "affiliate_accounts" ("id", "name", "platform", "status", "created_at")
VALUES ('affiliate_livougroup_default_tiktok', 'LivouGroup Default', 'tiktok', 'active', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "product_affiliate_links" ("id", "product_id", "affiliate_account_id", "platform", "link", "created_at")
SELECT 'pal_' || "id", "id", 'affiliate_livougroup_default_shopee', 'shopee', "shopee_link", to_char("created_at"::timestamptz, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "products"
WHERE "shopee_link" <> '';--> statement-breakpoint
INSERT INTO "product_affiliate_links" ("id", "product_id", "affiliate_account_id", "platform", "link", "created_at")
SELECT 'pal_' || "id" || '_tiktok', "id", 'affiliate_livougroup_default_tiktok', 'tiktok', "tiktok_link", to_char("created_at"::timestamptz, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "products"
WHERE "tiktok_link" IS NOT NULL AND "tiktok_link" <> '';--> statement-breakpoint
UPDATE "products" SET "shopee_link" = '';--> statement-breakpoint
UPDATE "products" SET "tiktok_link" = NULL WHERE "tiktok_link" IS NOT NULL;
