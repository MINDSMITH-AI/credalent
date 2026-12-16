-- AIV-P1-568: the contract step of migration 0035 (ADR-004 point 3): every reader and writer uses `state`, so the
-- `retired` flag goes. Archived definitions stay archived: `state` already holds it. DROP COLUMN fires no row trigger,
-- so the frozen-row triggers of published versions stay untouched.
ALTER TABLE "jobs"."catalogue_job_type" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" DROP COLUMN "retired";--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" DROP COLUMN "retired";