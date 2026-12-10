ALTER TABLE "jobs"."job" ADD COLUMN "applications_open_on" date;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "applications_close_on" date;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "applications_open_on" date;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "applications_close_on" date;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD CONSTRAINT "job_application_days_check" CHECK ("jobs"."job"."applications_close_on" is null or "jobs"."job"."applications_open_on" is null or "jobs"."job"."applications_open_on" <= "jobs"."job"."applications_close_on");