-- AIV-P1-560: skill requirements on a rubric version. Expand only (ADR-004 point 3): one new workspace-owned table and
-- one nullable column. FORCE ROW LEVEL SECURITY, the freeze of an approved version's rows and the skill weights rule
-- are appended below, as 0001 does for competencies (Drizzle emits ENABLE only).
CREATE TABLE "jobs"."rubric_skill" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"skill_key" text NOT NULL,
	"source" text NOT NULL,
	"competencies" text[] NOT NULL,
	"level_needed" integer NOT NULL,
	"type" text NOT NULL,
	"weight_percent" integer,
	"snapshot" jsonb,
	CONSTRAINT "rubric_skill_version_position_key" UNIQUE("workspace_id","rubric_version_id","position"),
	CONSTRAINT "rubric_skill_version_skill_key" UNIQUE("workspace_id","rubric_version_id","skill_key"),
	CONSTRAINT "rubric_skill_source_check" CHECK ("jobs"."rubric_skill"."source" in ('platform', 'workspace')),
	CONSTRAINT "rubric_skill_level_check" CHECK ("jobs"."rubric_skill"."level_needed" between 1 and 5),
	CONSTRAINT "rubric_skill_type_check" CHECK ("jobs"."rubric_skill"."type" in ('mandatory', 'desirable')),
	CONSTRAINT "rubric_skill_weight_check" CHECK ("jobs"."rubric_skill"."weight_percent" between 1 and 100),
	CONSTRAINT "rubric_skill_competencies_check" CHECK (cardinality("jobs"."rubric_skill"."competencies") >= 1)
);
--> statement-breakpoint
ALTER TABLE "jobs"."rubric_skill" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."rubric_version" ADD COLUMN "library_revision" integer;--> statement-breakpoint
ALTER TABLE "jobs"."rubric_skill" ADD CONSTRAINT "rubric_skill_rubric_version_fk" FOREIGN KEY ("workspace_id","rubric_version_id") REFERENCES "jobs"."rubric_version"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "rubric_skill_tenant_isolation" ON "jobs"."rubric_skill" AS PERMISSIVE FOR ALL TO public USING ("jobs"."rubric_skill"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."rubric_skill"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "rubric_skill_job_scope" ON "jobs"."rubric_skill" AS RESTRICTIVE FOR ALL TO public USING (exists (select 1 from "jobs"."rubric_version" where "jobs"."rubric_version"."id" = "jobs"."rubric_skill"."rubric_version_id")) WITH CHECK (exists (select 1 from "jobs"."rubric_version" where "jobs"."rubric_version"."id" = "jobs"."rubric_skill"."rubric_version_id"));--> statement-breakpoint
ALTER TABLE "jobs"."rubric_skill" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- An approved or superseded version's skills never change (its snapshot is written while it is still open); a synthetic
-- job's may be deleted, as its competencies' may (0014).
CREATE FUNCTION "jobs"."refuse_approved_skill_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."rubric_version" v
      WHERE v.id IN (OLD.rubric_version_id, NEW.rubric_version_id) AND v.status IN ('approved', 'superseded')
      AND NOT (TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM "jobs"."job" j WHERE j.id = v.job_id AND j.synthetic))) THEN
    RAISE EXCEPTION 'An approved rubric version cannot change.' USING ERRCODE = 'check_violation',
      CONSTRAINT = 'rubric_skill_version_frozen_check';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER "rubric_skill_version_frozen_check" BEFORE INSERT OR UPDATE OR DELETE ON "jobs"."rubric_skill"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_approved_skill_change"();
--> statement-breakpoint
-- Skill weights are their own scale: all unset, or all set and totalling 100, checked at commit as the competencies' are.
CREATE FUNCTION "jobs"."check_skill_weights"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  weighted integer;
  total integer;
BEGIN
  SELECT count(*), count(weight_percent), sum(weight_percent) INTO n, weighted, total FROM "jobs"."rubric_skill"
    WHERE rubric_version_id = coalesce(NEW.rubric_version_id, OLD.rubric_version_id);
  IF weighted > 0 AND (weighted <> n OR total <> 100) THEN
    RAISE EXCEPTION 'Skill weights must total 100' USING ERRCODE = 'check_violation',
      CONSTRAINT = 'rubric_skill_weights_total_check';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "rubric_skill_weights_total_check" AFTER INSERT OR UPDATE OR DELETE ON "jobs"."rubric_skill"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "jobs"."check_skill_weights"();
