CREATE TABLE "auto_schedule_publications" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"comment_text" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"locked_at" text,
	"locked_by_member_id" text,
	"snapshot" jsonb,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "auto_schedule_publications_content_id_unique" UNIQUE("content_id")
);
--> statement-breakpoint
CREATE TABLE "auto_schedule_stages" (
	"id" text PRIMARY KEY NOT NULL,
	"queue_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"method" text,
	"result_url" text,
	"result_at" text,
	"time_precision" text DEFAULT 'unknown',
	"external_id" text,
	"attempt_token" text,
	"attempt_number" integer DEFAULT 0 NOT NULL,
	"failure_code" text,
	"failure_message" text,
	"cart_confirmed" boolean,
	"recorded_by_member_id" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auto_schedule_publications" ADD CONSTRAINT "auto_schedule_publications_content_id_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."contents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_publications" ADD CONSTRAINT "auto_schedule_publications_locked_by_member_id_team_members_id_fk" FOREIGN KEY ("locked_by_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD CONSTRAINT "auto_schedule_stages_queue_id_auto_schedule_queue_id_fk" FOREIGN KEY ("queue_id") REFERENCES "public"."auto_schedule_queue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_schedule_stages" ADD CONSTRAINT "auto_schedule_stages_recorded_by_member_id_team_members_id_fk" FOREIGN KEY ("recorded_by_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auto_schedule_publications_content_idx" ON "auto_schedule_publications" USING btree ("content_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auto_schedule_stages_queue_kind_idx" ON "auto_schedule_stages" USING btree ("queue_id","kind");--> statement-breakpoint
CREATE INDEX "auto_schedule_stages_status_idx" ON "auto_schedule_stages" USING btree ("status");