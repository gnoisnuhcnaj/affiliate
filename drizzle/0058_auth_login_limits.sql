CREATE TABLE "iam"."login_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"expires_at" text NOT NULL
);
--> statement-breakpoint
REVOKE ALL ON "iam"."login_limits" FROM PUBLIC;
--> statement-breakpoint
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON iam.login_limits FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
