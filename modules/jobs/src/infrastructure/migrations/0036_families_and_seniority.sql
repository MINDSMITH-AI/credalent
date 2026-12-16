-- AIV-P1-556: job families (job types become their roles, keeping their keys, so pinned rubrics still resolve) and a
-- job's seniority (track and level; null is "not set"). Expand only (ADR-004 point 3). Every catalogue version, published
-- ones too, gets the families and its job types their family, so a pinned version reads "Family · Role"; the backfill
-- lifts the frozen-row trigger for its own UPDATE only and turns it back on (ENABLE ALWAYS), as 0035 did. A job type
-- the list below does not name (one an operator added on an environment) keeps a null family until placed.
CREATE TABLE "jobs"."catalogue_family" (
	"version" integer NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"label" jsonb NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	CONSTRAINT "catalogue_family_pkey" PRIMARY KEY("version","key"),
	CONSTRAINT "catalogue_family_key_check" CHECK ("jobs"."catalogue_family"."key" ~ '^[a-z][a-z0-9_]{2,47}$' and "jobs"."catalogue_family"."key" not in ('none', 'several', 'other')),
	CONSTRAINT "catalogue_family_label_check" CHECK (coalesce(jsonb_typeof("jobs"."catalogue_family"."label"->'en') = 'string' and btrim("jobs"."catalogue_family"."label"->>'en') <> '', false)),
	CONSTRAINT "catalogue_family_state_check" CHECK ("jobs"."catalogue_family"."state" in ('draft', 'published', 'deprecated', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" ADD COLUMN "family" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "seniority_track" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "seniority_level" text;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_family" ADD CONSTRAINT "catalogue_family_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE TRIGGER "catalogue_family_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_family"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_family_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_family"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_family" ENABLE ALWAYS TRIGGER "catalogue_family_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_family" ENABLE ALWAYS TRIGGER "catalogue_family_no_truncate";
--> statement-breakpoint
-- In a DO block: the catalogue tables have no tenant policy, so the statements see every row (migrations lint, AIV-P2-061).
DO $$
BEGIN
  INSERT INTO "jobs"."catalogue_family" ("version", "key", "position", "label")
  SELECT v."version", f."key", f."position", jsonb_build_object('en', f."label")
  FROM "jobs"."catalogue_version" v
  CROSS JOIN (VALUES
    ('engineering', 0, 'Software engineering'),
    ('ai_llm', 1, 'AI and LLM engineering'),
    ('data', 2, 'Data and machine learning'),
    ('product', 3, 'Product'),
    ('sales_family', 4, 'Sales'),
    ('writing_support', 5, 'Technical writing and support')
  ) AS f("key", "position", "label");
  ALTER TABLE "jobs"."catalogue_job_type" DISABLE TRIGGER "catalogue_job_type_frozen_check";
  UPDATE "jobs"."catalogue_job_type" t SET "family" = m."family"
  FROM (VALUES
    ('software_engineering', 'engineering'),
    ('qa_test_automation', 'engineering'),
    ('forward_deployed_engineering', 'engineering'),
    ('devops_sre', 'engineering'),
    ('engineering_management', 'engineering'),
    ('ai_llm_engineering', 'ai_llm'),
    ('data_ml', 'data'),
    ('product_management', 'product'),
    ('product_design', 'product'),
    ('product_owner', 'product'),
    ('product_technology_leadership', 'product'),
    ('sales', 'sales_family'),
    ('technical_writing_support', 'writing_support')
  ) AS m("job_type", "family")
  WHERE t."key" = m."job_type";
  ALTER TABLE "jobs"."catalogue_job_type" ENABLE ALWAYS TRIGGER "catalogue_job_type_frozen_check";
END $$;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" ADD CONSTRAINT "catalogue_job_type_family_fk" FOREIGN KEY ("version","family") REFERENCES "jobs"."catalogue_family"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD CONSTRAINT "job_seniority_check" CHECK (coalesce(("jobs"."job"."seniority_track" is null and "jobs"."job"."seniority_level" is null) or ("jobs"."job"."seniority_track" = 'individual' and "jobs"."job"."seniority_level" in ('entry', 'junior', 'mid', 'senior', 'staff', 'principal')) or ("jobs"."job"."seniority_track" = 'management' and "jobs"."job"."seniority_level" in ('lead', 'manager', 'senior_manager', 'director')), false));