CREATE TABLE "unggahans" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"platform" text NOT NULL,
	"social_account_id" text NOT NULL,
	"link_upload" text NOT NULL,
	"uploaded_at" text NOT NULL,
	"notes" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_social_account_id_social_accounts_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."social_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unggahans_uploaded_at_idx" ON "unggahans" USING btree ("uploaded_at");