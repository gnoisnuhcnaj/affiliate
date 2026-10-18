CREATE SCHEMA "iam";
--> statement-breakpoint
CREATE TABLE "iam"."applications" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."audit" (
	"id" text PRIMARY KEY NOT NULL,
	"identity_id" text NOT NULL,
	"actor_staff_id" text,
	"action" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."application_grants" (
	"organization_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"application_id" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "application_grants_organization_id_application_id_identity_id_pk" PRIMARY KEY("organization_id","application_id","identity_id")
);
--> statement-breakpoint
CREATE TABLE "iam"."identities" (
	"id" text PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"subject" text,
	"realm" text NOT NULL,
	"username" text NOT NULL,
	"email" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "iam_identity_realm_check" CHECK ("iam"."identities"."realm" in ('staff', 'creator')),
	CONSTRAINT "iam_identity_state_check" CHECK ("iam"."identities"."state" in ('pending', 'provisioned', 'uncertain', 'failed')),
	CONSTRAINT "iam_identity_subject_check" CHECK ("iam"."identities"."state" <> 'provisioned' or ("iam"."identities"."subject" is not null and "iam"."identities"."subject" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
	CONSTRAINT "iam_identity_username_check" CHECK ("iam"."identities"."username" = lower(trim("iam"."identities"."username")) and length("iam"."identities"."username") between 3 and 20),
	CONSTRAINT "iam_identity_email_check" CHECK ("iam"."identities"."email" = lower(trim("iam"."identities"."email")) and "iam"."identities"."email" like '%_@_%._%')
);
--> statement-breakpoint
CREATE TABLE "iam"."memberships" (
	"organization_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "memberships_organization_id_identity_id_pk" PRIMARY KEY("organization_id","identity_id"),
	CONSTRAINT "iam_membership_role_check" CHECK ("iam"."memberships"."role" in ('owner', 'member'))
);
--> statement-breakpoint
CREATE TABLE "iam"."organizations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."principal_mappings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"identity_id" text NOT NULL,
	"realm" text NOT NULL,
	"staff_id" text,
	"creator_profile_id" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "iam_principal_realm_check" CHECK (("iam"."principal_mappings"."realm" = 'staff' and "iam"."principal_mappings"."staff_id" is not null and "iam"."principal_mappings"."creator_profile_id" is null) or ("iam"."principal_mappings"."realm" = 'creator' and "iam"."principal_mappings"."creator_profile_id" is not null and "iam"."principal_mappings"."staff_id" is null))
);
--> statement-breakpoint
CREATE TABLE "iam"."provision_operations" (
	"id" text PRIMARY KEY NOT NULL,
	"identity_id" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"remote_subject" text,
	"email_ownership_confirmed" boolean DEFAULT false NOT NULL,
	"created_by_staff_id" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "provision_operations_identity_id_unique" UNIQUE("identity_id"),
	CONSTRAINT "iam_provision_state_check" CHECK ("iam"."provision_operations"."state" in ('pending', 'provisioned', 'uncertain', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "iam"."sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"mapping_id" text NOT NULL,
	"identity_revision" integer NOT NULL,
	"tokens_encrypted" text NOT NULL,
	"expires_at" text NOT NULL,
	"access_expires_at" text NOT NULL,
	"revoked_at" text,
	"refresh_lease" text,
	"refresh_lease_expires_at" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "iam"."audit" ADD CONSTRAINT "audit_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "iam"."identities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."audit" ADD CONSTRAINT "audit_actor_staff_id_team_members_id_fk" FOREIGN KEY ("actor_staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."application_grants" ADD CONSTRAINT "application_grants_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "iam"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."application_grants" ADD CONSTRAINT "application_grants_organization_id_identity_id_memberships_organization_id_identity_id_fk" FOREIGN KEY ("organization_id","identity_id") REFERENCES "iam"."memberships"("organization_id","identity_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."memberships" ADD CONSTRAINT "memberships_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "iam"."identities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."principal_mappings" ADD CONSTRAINT "principal_mappings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."principal_mappings" ADD CONSTRAINT "principal_mappings_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "iam"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."principal_mappings" ADD CONSTRAINT "principal_mappings_staff_id_team_members_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."principal_mappings" ADD CONSTRAINT "principal_mappings_creator_profile_id_freelancer_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."freelancer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "iam_identity_realm_unique" ON "iam"."identities" USING btree ("id","realm");--> statement-breakpoint
ALTER TABLE "iam"."principal_mappings" ADD CONSTRAINT "principal_mappings_identity_id_realm_identities_id_realm_fk" FOREIGN KEY ("identity_id","realm") REFERENCES "iam"."identities"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."provision_operations" ADD CONSTRAINT "provision_operations_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "iam"."identities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."provision_operations" ADD CONSTRAINT "provision_operations_created_by_staff_id_team_members_id_fk" FOREIGN KEY ("created_by_staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."sessions" ADD CONSTRAINT "sessions_mapping_id_principal_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "iam"."principal_mappings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "iam_identity_subject_unique" ON "iam"."identities" USING btree ("issuer","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "iam_identity_email_unique" ON "iam"."identities" USING btree ("issuer","email");--> statement-breakpoint
CREATE UNIQUE INDEX "iam_identity_username_unique" ON "iam"."identities" USING btree ("issuer","realm","username");--> statement-breakpoint
CREATE UNIQUE INDEX "iam_principal_context_unique" ON "iam"."principal_mappings" USING btree ("organization_id","application_id","identity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "iam_staff_principal_unique" ON "iam"."principal_mappings" USING btree ("application_id","staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX "iam_creator_principal_unique" ON "iam"."principal_mappings" USING btree ("application_id","creator_profile_id");--> statement-breakpoint
CREATE INDEX "iam_session_mapping_idx" ON "iam"."sessions" USING btree ("mapping_id");
--> statement-breakpoint
REVOKE ALL ON SCHEMA "iam" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA "iam" FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA iam FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA iam FROM %I', role_name);
    END IF;
  END LOOP;
END $$;