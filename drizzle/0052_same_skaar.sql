ALTER TABLE "creators" DROP CONSTRAINT "creators_name_key_unique";--> statement-breakpoint
ALTER TABLE "creators" ALTER COLUMN "employment_status" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "creators" ALTER COLUMN "date_join" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "creator_id" text;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_creator_id_unique" UNIQUE("creator_id");--> statement-breakpoint
CREATE FUNCTION provision_team_creator() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(74293);
  IF NEW.type = 'human' AND NEW.creator_id IS NULL THEN
    NEW.creator_id := 'team-creator:' || NEW.id;
    INSERT INTO creators (id, name, name_key, created_at, updated_at)
    VALUES (NEW.creator_id, NEW.name, lower(NEW.name), NEW.created_at, NEW.created_at);
  END IF;
  IF NEW.creator_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM freelancer_profiles WHERE creator_id = NEW.creator_id) THEN
      RAISE EXCEPTION 'Creator already belongs to a freelancer';
    END IF;
    UPDATE creators SET name = NEW.name, name_key = lower(NEW.name), updated_at = now()::text
    WHERE id = NEW.creator_id;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER team_creator_identity BEFORE INSERT OR UPDATE ON team_members FOR EACH ROW EXECUTE FUNCTION provision_team_creator();--> statement-breakpoint
UPDATE team_members SET name = name WHERE type = 'human';--> statement-breakpoint
CREATE FUNCTION guard_freelancer_creator() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(74293);
  IF EXISTS (SELECT 1 FROM team_members WHERE creator_id = NEW.creator_id) THEN
    RAISE EXCEPTION 'Creator already belongs to a staff member';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER freelancer_creator_identity BEFORE INSERT OR UPDATE OF creator_id ON freelancer_profiles FOR EACH ROW EXECUTE FUNCTION guard_freelancer_creator();