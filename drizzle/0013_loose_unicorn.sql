CREATE TABLE "unggahan_metrics" (
	"id" text PRIMARY KEY NOT NULL,
	"unggahan_id" text NOT NULL,
	"metrics" jsonb NOT NULL,
	"source" text DEFAULT 'agent' NOT NULL,
	"measured_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "latest_metrics" jsonb;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "latest_delta" jsonb;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "latest_measured_at" text;--> statement-breakpoint
ALTER TABLE "unggahans" ADD COLUMN "refresh_status" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "unggahan_metrics" ADD CONSTRAINT "unggahan_metrics_unggahan_id_unggahans_id_fk" FOREIGN KEY ("unggahan_id") REFERENCES "public"."unggahans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unggahan_metrics_unggahan_measured_idx" ON "unggahan_metrics" USING btree ("unggahan_id","measured_at");