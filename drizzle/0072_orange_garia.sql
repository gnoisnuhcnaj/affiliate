ALTER TABLE "accounts" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "content_products" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "content_slides" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "workspace_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_workspace_id_unique" ON "accounts" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "contents_workspace_id_unique" ON "contents" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_workspace_id_unique" ON "products" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_products" ADD CONSTRAINT "content_products_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_products" ADD CONSTRAINT "content_products_workspace_content_fk" FOREIGN KEY ("workspace_id","content_id") REFERENCES "public"."contents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_products" ADD CONSTRAINT "content_products_workspace_product_fk" FOREIGN KEY ("workspace_id","product_id") REFERENCES "public"."products"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_slides" ADD CONSTRAINT "content_slides_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_slides" ADD CONSTRAINT "content_slides_workspace_content_fk" FOREIGN KEY ("workspace_id","content_id") REFERENCES "public"."contents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;