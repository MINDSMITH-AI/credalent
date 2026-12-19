CREATE TABLE "jobs"."catalogue_competency" (
	"version" integer NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"meaning" text NOT NULL,
	"evidence" text NOT NULL,
	"level_1" text NOT NULL,
	"level_2" text NOT NULL,
	"level_3" text NOT NULL,
	"level_4" text NOT NULL,
	"level_5" text NOT NULL,
	"indicators" text[] DEFAULT '{}'::text[] NOT NULL,
	"negative_indicators" text[] DEFAULT '{}'::text[] NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	CONSTRAINT "catalogue_competency_pkey" PRIMARY KEY("version","key"),
	CONSTRAINT "catalogue_competency_key_check" CHECK ("jobs"."catalogue_competency"."key" ~ '^[a-z][a-z0-9_]{2,47}$' and "jobs"."catalogue_competency"."key" not in ('none', 'several', 'other')),
	CONSTRAINT "catalogue_competency_text_check" CHECK (btrim("jobs"."catalogue_competency"."name") <> '' and btrim("jobs"."catalogue_competency"."meaning") <> '' and btrim("jobs"."catalogue_competency"."evidence") <> '' and btrim("jobs"."catalogue_competency"."level_1") <> '' and btrim("jobs"."catalogue_competency"."level_2") <> '' and btrim("jobs"."catalogue_competency"."level_3") <> '' and btrim("jobs"."catalogue_competency"."level_4") <> '' and btrim("jobs"."catalogue_competency"."level_5") <> ''),
	CONSTRAINT "catalogue_competency_state_check" CHECK ("jobs"."catalogue_competency"."state" in ('draft', 'published', 'deprecated', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "jobs"."catalogue_job_type_competency" (
	"version" integer NOT NULL,
	"job_type_key" text NOT NULL,
	"competency_key" text NOT NULL,
	"position" integer NOT NULL,
	"weight_percent" integer NOT NULL,
	"level_needed" integer NOT NULL,
	"type" text NOT NULL,
	CONSTRAINT "catalogue_job_type_competency_pkey" PRIMARY KEY("version","job_type_key","competency_key"),
	CONSTRAINT "catalogue_job_type_competency_weight_check" CHECK ("jobs"."catalogue_job_type_competency"."weight_percent" between 1 and 100),
	CONSTRAINT "catalogue_job_type_competency_level_check" CHECK ("jobs"."catalogue_job_type_competency"."level_needed" between 1 and 5),
	CONSTRAINT "catalogue_job_type_competency_type_check" CHECK ("jobs"."catalogue_job_type_competency"."type" in ('mandatory', 'desirable'))
);
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" DROP CONSTRAINT "catalogue_job_type_starters_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_competency" ADD CONSTRAINT "catalogue_competency_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type_competency" ADD CONSTRAINT "catalogue_job_type_competency_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type_competency" ADD CONSTRAINT "catalogue_job_type_competency_job_type_fk" FOREIGN KEY ("version","job_type_key") REFERENCES "jobs"."catalogue_job_type"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type_competency" ADD CONSTRAINT "catalogue_job_type_competency_competency_fk" FOREIGN KEY ("version","competency_key") REFERENCES "jobs"."catalogue_competency"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" ADD CONSTRAINT "catalogue_job_type_starters_check" CHECK (cardinality("jobs"."catalogue_job_type"."starter_competencies") between 1 and 10);--> statement-breakpoint
CREATE TRIGGER "catalogue_competency_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_competency"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_competency_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_competency"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_competency" ENABLE ALWAYS TRIGGER "catalogue_competency_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_competency" ENABLE ALWAYS TRIGGER "catalogue_competency_no_truncate";
--> statement-breakpoint
CREATE TRIGGER "catalogue_job_type_competency_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_job_type_competency"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_job_type_competency_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_job_type_competency"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type_competency" ENABLE ALWAYS TRIGGER "catalogue_job_type_competency_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type_competency" ENABLE ALWAYS TRIGGER "catalogue_job_type_competency_no_truncate";
