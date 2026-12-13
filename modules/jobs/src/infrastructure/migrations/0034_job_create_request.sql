ALTER TABLE "jobs"."job" ADD COLUMN "create_request_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "job_create_request_idx" ON "jobs"."job" USING btree ("workspace_id","create_request_id");