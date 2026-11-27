CREATE TABLE "workspace_members" (
	"workspace_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"mapping_id" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "workspace_members_workspace_id_identity_id_pk" PRIMARY KEY("workspace_id","identity_id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "workspaces_name_check" CHECK (length(trim("workspaces"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_scope_unique" ON "workspaces" USING btree ("id","organization_id","application_id");--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_mapping_id_principal_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "iam"."principal_mappings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_organization_id_application_id_workspaces_id_organization_id_application_id_fk" FOREIGN KEY ("workspace_id","organization_id","application_id") REFERENCES "public"."workspaces"("id","organization_id","application_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_organization_id_application_id_identity_id_application_grants_organization_id_application_id_identity_id_fk" FOREIGN KEY ("organization_id","application_id","identity_id") REFERENCES "iam"."application_grants"("organization_id","application_id","identity_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "iam"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_members_mapping_unique" ON "workspace_members" USING btree ("workspace_id","mapping_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_org_app_unique" ON "workspaces" USING btree ("organization_id","application_id");