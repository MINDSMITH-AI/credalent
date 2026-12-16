-- AIV-P1-557: levels 2 and 4 and the indicators beside each competency and regional hint. Expand only (ADR-004 point 3):
-- the new level columns are nullable because published versions never change (ADR-013 point 4) and hold levels 1, 3 and 5 only.
ALTER TABLE "jobs"."catalogue_pack_competency" ADD COLUMN "level_2" text;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ADD COLUMN "level_4" text;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ADD COLUMN "indicators" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_pack_competency" ADD COLUMN "negative_indicators" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD COLUMN "level_2" text;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD COLUMN "level_4" text;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD COLUMN "indicators" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."catalogue_regional_hint" ADD COLUMN "negative_indicators" text[] DEFAULT '{}'::text[] NOT NULL;