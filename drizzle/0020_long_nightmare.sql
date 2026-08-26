CREATE TABLE "account_history" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"changed_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" DROP CONSTRAINT "accounts_username_unique";--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "daily_limit" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "daily_limit" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "platform" text DEFAULT 'threads' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "password_encrypted" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "persona" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "pic" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "handled_by" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "archived_at" text;--> statement-breakpoint
ALTER TABLE "account_history" ADD CONSTRAINT "account_history_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_history_account_changed_idx" ON "account_history" USING btree ("account_id","changed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_platform_username_active_idx" ON "accounts" USING btree ("platform","username") WHERE archived_at IS NULL;