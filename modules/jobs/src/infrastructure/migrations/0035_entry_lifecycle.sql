-- AIV-P1-555: a definition's lifecycle (draft, published, deprecated, archived) replaces the "retired" flag; retired
-- entries become archived. Published versions never change (ADR-013 point 4), so the backfill lifts the frozen-row
-- trigger for its own UPDATE only and turns it back on (ENABLE ALWAYS) in the same migration.
ALTER TABLE "jobs"."catalogue_job_type" ADD COLUMN "state" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" ADD COLUMN "state" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ADD COLUMN "state" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" ADD COLUMN "state" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD COLUMN "state" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" DISABLE TRIGGER "catalogue_job_type_frozen_check";--> statement-breakpoint
UPDATE "jobs"."catalogue_job_type" SET "state" = 'archived' WHERE "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" ENABLE ALWAYS TRIGGER "catalogue_job_type_frozen_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" DISABLE TRIGGER "catalogue_pack_frozen_check";--> statement-breakpoint
UPDATE "jobs"."catalogue_pack" SET "state" = 'archived' WHERE "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" ENABLE ALWAYS TRIGGER "catalogue_pack_frozen_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" DISABLE TRIGGER "catalogue_pack_competency_frozen_check";--> statement-breakpoint
UPDATE "jobs"."catalogue_pack_competency" SET "state" = 'archived' WHERE "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ENABLE ALWAYS TRIGGER "catalogue_pack_competency_frozen_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" DISABLE TRIGGER "catalogue_region_frozen_check";--> statement-breakpoint
UPDATE "jobs"."catalogue_region" SET "state" = 'archived' WHERE "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" ENABLE ALWAYS TRIGGER "catalogue_region_frozen_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" DISABLE TRIGGER "catalogue_regional_hint_frozen_check";--> statement-breakpoint
UPDATE "jobs"."catalogue_regional_hint" SET "state" = 'archived' WHERE "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ENABLE ALWAYS TRIGGER "catalogue_regional_hint_frozen_check";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_job_type" ADD CONSTRAINT "catalogue_job_type_state_check" CHECK ("jobs"."catalogue_job_type"."state" in ('draft', 'published', 'deprecated', 'archived'));--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" ADD CONSTRAINT "catalogue_pack_state_check" CHECK ("jobs"."catalogue_pack"."state" in ('draft', 'published', 'deprecated', 'archived'));--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ADD CONSTRAINT "catalogue_pack_competency_state_check" CHECK ("jobs"."catalogue_pack_competency"."state" in ('draft', 'published', 'deprecated', 'archived'));--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" ADD CONSTRAINT "catalogue_region_state_check" CHECK ("jobs"."catalogue_region"."state" in ('draft', 'published', 'deprecated', 'archived'));--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD CONSTRAINT "catalogue_regional_hint_state_check" CHECK ("jobs"."catalogue_regional_hint"."state" in ('draft', 'published', 'deprecated', 'archived'));