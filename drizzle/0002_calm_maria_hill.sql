PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`filename` text NOT NULL,
	`affiliate_link` text NOT NULL,
	`uploaded_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_photos`("id", "filename", "affiliate_link", "uploaded_at") SELECT "id", "filename", "affiliate_link", "uploaded_at" FROM `photos`;--> statement-breakpoint
DROP TABLE `photos`;--> statement-breakpoint
ALTER TABLE `__new_photos` RENAME TO `photos`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `collections` DROP COLUMN `affiliate_link`;