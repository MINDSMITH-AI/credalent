ALTER TABLE "jobs"."competency" ADD COLUMN "candidate_evidence" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "contract" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "work_pattern" text;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "contract" text;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "work_pattern" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD CONSTRAINT "job_contract_check" CHECK ("jobs"."job"."contract" in ('permanent', 'fixed_term', 'freelance'));--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD CONSTRAINT "job_work_pattern_check" CHECK ("jobs"."job"."work_pattern" in ('on_site', 'hybrid', 'remote'));