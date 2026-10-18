-- Persistent revocation: reactivation never resurrects cookies or MFA challenges.
CREATE FUNCTION iam.revoke_mapping_sessions(mapping_ids text[]) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  UPDATE iam.sessions SET revoked_at = COALESCE(revoked_at, to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    refresh_lease = NULL, refresh_lease_expires_at = NULL WHERE mapping_id = ANY(mapping_ids);
  UPDATE iam.login_challenges SET consumed_at = COALESCE(consumed_at, to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    WHERE mapping_id = ANY(mapping_ids);
END $$;
--> statement-breakpoint
CREATE FUNCTION iam.revoke_changed_access() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE mapping_ids text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'memberships' THEN
      SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE organization_id = OLD.organization_id AND identity_id = OLD.identity_id;
    ELSIF TG_TABLE_NAME = 'application_grants' THEN
      SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE organization_id = OLD.organization_id AND identity_id = OLD.identity_id AND application_id = OLD.application_id;
    END IF;
    IF mapping_ids IS NOT NULL THEN PERFORM iam.revoke_mapping_sessions(mapping_ids); END IF;
    RETURN OLD;
  END IF;
  IF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'identities' THEN
    IF NEW.active IS NOT DISTINCT FROM OLD.active AND NEW.state IS NOT DISTINCT FROM OLD.state
      AND NEW.revision IS NOT DISTINCT FROM OLD.revision AND NEW.subject IS NOT DISTINCT FROM OLD.subject
      AND NEW.issuer IS NOT DISTINCT FROM OLD.issuer THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE identity_id = OLD.id;
  ELSIF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'organizations' THEN
    IF NEW.active IS NOT DISTINCT FROM OLD.active THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE organization_id = OLD.id;
  ELSIF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'applications' THEN
    IF NEW.active IS NOT DISTINCT FROM OLD.active THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE application_id = OLD.id;
  ELSIF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'memberships' THEN
    IF NEW.active IS NOT DISTINCT FROM OLD.active AND NEW.role IS NOT DISTINCT FROM OLD.role
      AND NEW.identity_id IS NOT DISTINCT FROM OLD.identity_id AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE organization_id = OLD.organization_id AND identity_id = OLD.identity_id;
  ELSIF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'application_grants' THEN
    IF NEW.active IS NOT DISTINCT FROM OLD.active AND NEW.identity_id IS NOT DISTINCT FROM OLD.identity_id
      AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id AND NEW.application_id IS NOT DISTINCT FROM OLD.application_id THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings
      WHERE organization_id = OLD.organization_id AND identity_id = OLD.identity_id AND application_id = OLD.application_id;
  ELSIF TG_TABLE_SCHEMA = 'iam' AND TG_TABLE_NAME = 'principal_mappings' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    mapping_ids := ARRAY[OLD.id];
  ELSIF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'team_members' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.role IS NOT DISTINCT FROM OLD.role AND NEW.type IS NOT DISTINCT FROM OLD.type
      AND NEW.allowed_pages IS NOT DISTINCT FROM OLD.allowed_pages AND NEW.can_manage_affiliate_links IS NOT DISTINCT FROM OLD.can_manage_affiliate_links THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE staff_id = OLD.id;
  ELSIF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'freelancer_profiles' THEN
    IF NEW.session_version IS NOT DISTINCT FROM OLD.session_version AND NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at
      AND NEW.creator_id IS NOT DISTINCT FROM OLD.creator_id THEN RETURN NEW; END IF;
    SELECT array_agg(id) INTO mapping_ids FROM iam.principal_mappings WHERE creator_profile_id = OLD.id;
  ELSIF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'creators' THEN
    IF NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at AND NEW.employment_status IS NOT DISTINCT FROM OLD.employment_status THEN RETURN NEW; END IF;
    SELECT array_agg(m.id) INTO mapping_ids FROM iam.principal_mappings m JOIN public.freelancer_profiles f ON f.id = m.creator_profile_id WHERE f.creator_id = OLD.id;
  END IF;
  IF mapping_ids IS NOT NULL THEN PERFORM iam.revoke_mapping_sessions(mapping_ids); END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER iam_identity_revoke AFTER UPDATE ON iam.identities FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_organization_revoke AFTER UPDATE ON iam.organizations FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_application_revoke AFTER UPDATE ON iam.applications FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_membership_revoke AFTER UPDATE OR DELETE ON iam.memberships FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_grant_revoke AFTER UPDATE OR DELETE ON iam.application_grants FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_mapping_revoke AFTER UPDATE ON iam.principal_mappings FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_staff_revoke AFTER UPDATE ON public.team_members FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_creator_profile_revoke AFTER UPDATE ON public.freelancer_profiles FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
CREATE TRIGGER iam_creator_revoke AFTER UPDATE ON public.creators FOR EACH ROW EXECUTE FUNCTION iam.revoke_changed_access();
--> statement-breakpoint
REVOKE ALL ON FUNCTION iam.revoke_mapping_sessions(text[]) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION iam.revoke_changed_access() FROM PUBLIC;
