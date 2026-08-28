ALTER TABLE "accounts" ADD COLUMN "pic_member_id" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "pic_member_id" text;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "pic_member_id" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_pic_member_id_team_members_id_fk" FOREIGN KEY ("pic_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_pic_member_id_team_members_id_fk" FOREIGN KEY ("pic_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_pic_member_id_team_members_id_fk" FOREIGN KEY ("pic_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;