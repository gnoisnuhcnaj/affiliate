CREATE TABLE "unggahan_products" (
	"id" text PRIMARY KEY NOT NULL,
	"unggahan_id" text NOT NULL,
	"product_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "caption" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "music" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "pic_member_id" text;--> statement-breakpoint
ALTER TABLE "unggahan_products" ADD CONSTRAINT "unggahan_products_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unggahan_products" ADD CONSTRAINT "unggahan_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unggahan_products_unggahan_position_idx" ON "unggahan_products" USING btree ("unggahan_id","position");--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_pic_member_id_team_members_id_fk" FOREIGN KEY ("pic_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;