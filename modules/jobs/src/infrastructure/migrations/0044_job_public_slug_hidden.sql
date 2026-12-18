-- AIV-P1-668: a job's own public slug from creation (null until the backfill), the hide switch, and the listing flag on public_job.
ALTER TABLE "jobs"."job" ADD COLUMN "public_slug" text;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "hidden_from_candidates" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "listed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD CONSTRAINT "job_public_slug_key" UNIQUE("public_slug");