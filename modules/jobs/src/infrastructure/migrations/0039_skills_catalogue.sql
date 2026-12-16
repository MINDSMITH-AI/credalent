-- AIV-P1-558: the skills catalogue (skills, aliases, links to competencies) as versioned master data, and the review queue
-- of skills the assistant proposed. Expand only (ADR-004 point 3): new tables, nothing existing changes. The catalogue
-- tables are frozen once their version is published, as the others are (migration 0016, ENABLE ALWAYS as 0036 did);
-- `skill_proposal` is not versioned and stays writable. No workspace id anywhere: platform tables (ADR-013).
CREATE TABLE "jobs"."catalogue_skill" (
	"version" integer NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"level_1" text NOT NULL,
	"level_2" text NOT NULL,
	"level_3" text NOT NULL,
	"level_4" text NOT NULL,
	"level_5" text NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	CONSTRAINT "catalogue_skill_pkey" PRIMARY KEY("version","key"),
	CONSTRAINT "catalogue_skill_key_check" CHECK ("jobs"."catalogue_skill"."key" ~ '^[a-z][a-z0-9_]{2,47}$' and "jobs"."catalogue_skill"."key" not in ('none', 'several', 'other')),
	CONSTRAINT "catalogue_skill_text_check" CHECK (btrim("jobs"."catalogue_skill"."name") <> '' and btrim("jobs"."catalogue_skill"."description") <> '' and btrim("jobs"."catalogue_skill"."level_1") <> '' and btrim("jobs"."catalogue_skill"."level_2") <> '' and btrim("jobs"."catalogue_skill"."level_3") <> '' and btrim("jobs"."catalogue_skill"."level_4") <> '' and btrim("jobs"."catalogue_skill"."level_5") <> ''),
	CONSTRAINT "catalogue_skill_category_check" CHECK ("jobs"."catalogue_skill"."category" in ('technical', 'tool', 'framework', 'method', 'domain', 'behavioural', 'leadership')),
	CONSTRAINT "catalogue_skill_state_check" CHECK ("jobs"."catalogue_skill"."state" in ('draft', 'published', 'deprecated', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "jobs"."catalogue_skill_alias" (
	"version" integer NOT NULL,
	"skill_key" text NOT NULL,
	"normalised" text NOT NULL,
	"alias" text NOT NULL,
	"context" text,
	CONSTRAINT "catalogue_skill_alias_pkey" PRIMARY KEY("version","skill_key","normalised"),
	CONSTRAINT "catalogue_skill_alias_text_check" CHECK (btrim("jobs"."catalogue_skill_alias"."alias") <> '' and btrim("jobs"."catalogue_skill_alias"."normalised") <> '')
);
--> statement-breakpoint
CREATE TABLE "jobs"."catalogue_skill_link" (
	"version" integer NOT NULL,
	"skill_key" text NOT NULL,
	"pack_key" text DEFAULT '' NOT NULL,
	"competency_key" text NOT NULL,
	"competency" text NOT NULL,
	"importance" integer NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "catalogue_skill_link_pkey" PRIMARY KEY("version","skill_key","pack_key","competency_key"),
	CONSTRAINT "catalogue_skill_link_text_check" CHECK (btrim("jobs"."catalogue_skill_link"."competency") <> '' and btrim("jobs"."catalogue_skill_link"."competency_key") <> ''),
	CONSTRAINT "catalogue_skill_link_importance_check" CHECK ("jobs"."catalogue_skill_link"."importance" between 1 and 5),
	CONSTRAINT "catalogue_skill_link_role_check" CHECK ("jobs"."catalogue_skill_link"."role" in ('fundamental', 'supporting'))
);
--> statement-breakpoint
CREATE TABLE "jobs"."skill_proposal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"normalised_name" text NOT NULL,
	"category_guess" text,
	"source" text NOT NULL,
	"excerpt" text NOT NULL,
	"nearest" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"proposed_at" timestamp with time zone NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decided_reason" text,
	"decided_skill" text,
	CONSTRAINT "skill_proposal_text_check" CHECK (btrim("jobs"."skill_proposal"."name") <> '' and btrim("jobs"."skill_proposal"."normalised_name") <> '' and btrim("jobs"."skill_proposal"."excerpt") <> '' and char_length("jobs"."skill_proposal"."excerpt") <= 400 and char_length("jobs"."skill_proposal"."name") <= 120),
	CONSTRAINT "skill_proposal_source_check" CHECK ("jobs"."skill_proposal"."source" = 'job_description'),
	CONSTRAINT "skill_proposal_status_check" CHECK ("jobs"."skill_proposal"."status" in ('pending', 'approved', 'merged', 'rejected')),
	CONSTRAINT "skill_proposal_decided_check" CHECK (("jobs"."skill_proposal"."status" = 'pending') = ("jobs"."skill_proposal"."decided_by" is null and "jobs"."skill_proposal"."decided_at" is null and "jobs"."skill_proposal"."decided_reason" is null) and ("jobs"."skill_proposal"."status" in ('approved', 'merged')) = ("jobs"."skill_proposal"."decided_skill" is not null)),
	CONSTRAINT "skill_proposal_reason_check" CHECK ("jobs"."skill_proposal"."decided_reason" is null or char_length(btrim("jobs"."skill_proposal"."decided_reason")) >= 10)
);
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill" ADD CONSTRAINT "catalogue_skill_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_alias" ADD CONSTRAINT "catalogue_skill_alias_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_alias" ADD CONSTRAINT "catalogue_skill_alias_skill_fk" FOREIGN KEY ("version","skill_key") REFERENCES "jobs"."catalogue_skill"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_alias" ADD CONSTRAINT "catalogue_skill_alias_context_fk" FOREIGN KEY ("version","context") REFERENCES "jobs"."catalogue_family"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_link" ADD CONSTRAINT "catalogue_skill_link_version_catalogue_version_version_fk" FOREIGN KEY ("version") REFERENCES "jobs"."catalogue_version"("version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_link" ADD CONSTRAINT "catalogue_skill_link_skill_fk" FOREIGN KEY ("version","skill_key") REFERENCES "jobs"."catalogue_skill"("version","key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalogue_skill_alias_lookup_idx" ON "jobs"."catalogue_skill_alias" USING btree ("version","normalised");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_proposal_pending_name_idx" ON "jobs"."skill_proposal" USING btree ("normalised_name") WHERE "jobs"."skill_proposal"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "skill_proposal_status_idx" ON "jobs"."skill_proposal" USING btree ("status","proposed_at");
--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_skill"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_skill"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill" ENABLE ALWAYS TRIGGER "catalogue_skill_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill" ENABLE ALWAYS TRIGGER "catalogue_skill_no_truncate";--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_alias_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_skill_alias"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_alias_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_skill_alias"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_alias" ENABLE ALWAYS TRIGGER "catalogue_skill_alias_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_alias" ENABLE ALWAYS TRIGGER "catalogue_skill_alias_no_truncate";--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_link_frozen_check" BEFORE UPDATE OR DELETE ON "jobs"."catalogue_skill_link"
  FOR EACH ROW EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
CREATE TRIGGER "catalogue_skill_link_no_truncate" BEFORE TRUNCATE ON "jobs"."catalogue_skill_link"
  FOR EACH STATEMENT EXECUTE FUNCTION "jobs"."refuse_published_catalogue_change"();
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_link" ENABLE ALWAYS TRIGGER "catalogue_skill_link_frozen_check";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_skill_link" ENABLE ALWAYS TRIGGER "catalogue_skill_link_no_truncate";
