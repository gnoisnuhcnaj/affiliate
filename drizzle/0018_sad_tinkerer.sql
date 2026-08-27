-- Ticket 03 (ADR-0009): migrate the two legacy account tables into the unified
-- registry `accounts`, repoint the referencing FKs, then drop the old tables.
-- Every legacy row KEEPS ITS ID so `unggahans.social_account_id` and
-- `product_affiliate_links.affiliate_account_id` stay valid without remapping.
--
-- Name disambiguation runs BEFORE the inserts: the registry enforces an active
-- (platform, username) uniqueness the legacy tables never shared with it or
-- with each other. Colliding handles gain a suffix instead of failing boot.
ALTER TABLE "affiliate_accounts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "social_accounts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "social_accounts" s SET "name" = s."name" || ' ·sosmed'
WHERE EXISTS (
  SELECT 1 FROM "accounts" a
  WHERE a."platform" = s."platform" AND lower(a."username") = lower(s."name")
) OR EXISTS (
  -- The legacy table had no unique constraint; keep only the earliest row of
  -- an exact duplicate group unsuffixed so the backfill cannot collide.
  SELECT 1 FROM "social_accounts" s2
  WHERE s2."id" < s."id" AND s2."platform" = s."platform" AND lower(s2."name") = lower(s."name")
);--> statement-breakpoint
UPDATE "affiliate_accounts" f SET "name" = f."name" || ' ·afiliasi'
WHERE EXISTS (
  SELECT 1 FROM "accounts" a
  WHERE a."platform" = f."platform" AND lower(a."username") = lower(f."name")
) OR EXISTS (
  SELECT 1 FROM "social_accounts" s
  WHERE s."platform" = f."platform" AND lower(s."name") = lower(f."name")
);--> statement-breakpoint
INSERT INTO "accounts" ("id", "platform", "username", "email", "password_encrypted", "persona", "pic", "daily_limit", "handled_by", "status", "archived_at", "created_at")
SELECT s."id", s."platform", s."name", NULL, NULL,
       NULLIF(s."notes", ''), -- legacy free-form notes land in persona (closest field; editable afterwards)
       NULL, NULL, s."handled_by", s."status", NULL, s."created_at"
FROM "social_accounts" s;--> statement-breakpoint
INSERT INTO "accounts" ("id", "platform", "username", "email", "password_encrypted", "persona", "pic", "daily_limit", "handled_by", "status", "archived_at", "created_at")
SELECT f."id", f."platform", f."name", NULL, NULL,
       NULLIF(f."notes", ''),
       NULL, NULL, NULL, f."status", NULL, f."created_at"
FROM "affiliate_accounts" f;--> statement-breakpoint
ALTER TABLE "product_affiliate_links" DROP CONSTRAINT "product_affiliate_links_affiliate_account_id_affiliate_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "unggahans" DROP CONSTRAINT "unggahans_social_account_id_social_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "product_affiliate_links" ADD CONSTRAINT "product_affiliate_links_affiliate_account_id_accounts_id_fk" FOREIGN KEY ("affiliate_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unggahans" ADD CONSTRAINT "unggahans_social_account_id_accounts_id_fk" FOREIGN KEY ("social_account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
DROP TABLE "affiliate_accounts" CASCADE;--> statement-breakpoint
DROP TABLE "social_accounts" CASCADE;
