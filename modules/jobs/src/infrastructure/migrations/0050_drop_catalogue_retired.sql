-- Custom migration (drizzle-kit generate --custom), AIV-P1-684: the contract step of 0043. No release still selects
-- `retired` (0043 is deployed to dev and test), and `state` has carried the lifecycle since 0035. DROP COLUMN is DDL, so
-- the frozen-version row triggers neither fire nor change: a published version stays frozen (ADR-013 point 4).
ALTER TABLE "jobs"."catalogue_job_type" DROP COLUMN "retired";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack" DROP COLUMN "retired";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" DROP COLUMN "retired";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_region" DROP COLUMN "retired";
--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" DROP COLUMN "retired";
