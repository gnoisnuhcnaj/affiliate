CREATE TABLE "iam"."login_challenges" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"mapping_id" text NOT NULL,
	"identity_revision" integer NOT NULL,
	"tokens_encrypted" text NOT NULL,
	"factor_id" text NOT NULL,
	"challenge_id" text NOT NULL,
	"expires_at" text NOT NULL,
	"consumed_at" text,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "iam"."login_challenges" ADD CONSTRAINT "login_challenges_mapping_id_principal_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "iam"."principal_mappings"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON "iam"."login_challenges" FROM PUBLIC;
--> statement-breakpoint
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON iam.login_challenges FROM %I', role_name);
    END IF;
  END LOOP;
END $$;