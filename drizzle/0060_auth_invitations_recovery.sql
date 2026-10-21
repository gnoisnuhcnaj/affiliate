CREATE TABLE "iam"."invitation_claim_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"invitation_id" text NOT NULL,
	"expires_at" text NOT NULL,
	"created_at" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"issuer" text NOT NULL,
	"organization_id" text NOT NULL,
	"application_id" text NOT NULL,
	"realm" text NOT NULL,
	"inviter_staff_id" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"email" text,
	"state" text DEFAULT 'open' NOT NULL,
	"expires_at" text NOT NULL,
	"revoked_at" text,
	"claimed_at" text,
	"completed_at" text,
	"identity_id" text,
	"operation_id" text,
	"claimed_session_hash" text,
	"principal_revision" integer,
	"profile_revision" integer,
	"principal_snapshot" text,
	"created_at" text NOT NULL,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "iam_invitation_realm_check" CHECK ("iam"."invitations"."realm" in ('staff', 'creator')),
	CONSTRAINT "iam_invitation_state_check" CHECK ("iam"."invitations"."state" in ('open', 'claimed', 'uncertain', 'completed', 'revoked')),
	CONSTRAINT "iam_invitation_binding_check" CHECK (("iam"."invitations"."identity_id" is null and "iam"."invitations"."operation_id" is null and "iam"."invitations"."state" in ('open', 'revoked')) or ("iam"."invitations"."identity_id" is not null and "iam"."invitations"."operation_id" is not null and "iam"."invitations"."state" in ('claimed', 'uncertain', 'completed', 'revoked')))
);
--> statement-breakpoint
CREATE TABLE "iam"."recovery_attempts" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"issuer" text,
	"realm" text NOT NULL,
	"identity_id" text,
	"subject" text,
	"email" text,
	"identity_revision" integer,
	"state" text DEFAULT 'unknown' NOT NULL,
	"recoverable_state" text,
	"provider_tokens_encrypted" text,
	"created_at" text NOT NULL,
	"expires_at" text NOT NULL,
	"verified_at" text,
	"completed_at" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "iam_recovery_realm_check" CHECK ("iam"."recovery_attempts"."realm" in ('staff', 'creator')),
	CONSTRAINT "iam_recovery_attempt_attempt_id_unique" UNIQUE("attempt_id"),
	CONSTRAINT "iam_recovery_state_check" CHECK ("iam"."recovery_attempts"."state" in ('unknown', 'pending', 'verified', 'uncertain', 'completed', 'failed')),
	CONSTRAINT "iam_recovery_proof_check" CHECK (("iam"."recovery_attempts"."state" not in ('verified', 'uncertain') or ("iam"."recovery_attempts"."provider_tokens_encrypted" is not null and "iam"."recovery_attempts"."verified_at" is not null and "iam"."recovery_attempts"."identity_id" is not null and "iam"."recovery_attempts"."subject" is not null and "iam"."recovery_attempts"."identity_revision" is not null)))
);
--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "creators" ADD COLUMN "last_name" text;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "last_name" text;--> statement-breakpoint
ALTER TABLE "iam"."invitation_claim_sessions" ADD CONSTRAINT "invitation_claim_sessions_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "iam"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."invitations" ADD CONSTRAINT "invitations_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "iam"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."invitations" ADD CONSTRAINT "invitations_inviter_staff_id_team_members_id_fk" FOREIGN KEY ("inviter_staff_id") REFERENCES "public"."team_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."invitations" ADD CONSTRAINT "invitations_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "iam"."identities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."invitations" ADD CONSTRAINT "invitations_operation_id_provision_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "iam"."provision_operations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."recovery_attempts" ADD CONSTRAINT "recovery_attempts_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "iam"."identities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "iam_invitation_claim_invitation_idx" ON "iam"."invitation_claim_sessions" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX "iam_invitation_scope_created_idx" ON "iam"."invitations" USING btree ("organization_id","application_id","created_at");--> statement-breakpoint
CREATE INDEX "iam_recovery_identity_created_idx" ON "iam"."recovery_attempts" USING btree ("identity_id","created_at");--> statement-breakpoint
REVOKE ALL ON TABLE "iam"."invitations", "iam"."invitation_claim_sessions", "iam"."recovery_attempts" FROM PUBLIC;--> statement-breakpoint
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON iam.invitations, iam.invitation_claim_sessions, iam.recovery_attempts FROM %I', role_name);
    END IF;
  END LOOP;
END $$;