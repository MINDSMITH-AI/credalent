-- AIV-P1-670: a job's notes and the file its description was read from. Expand only (ADR-004 point 3): one nullable column and
-- one workspace-owned table; FORCE ROW LEVEL SECURITY is appended below, as 0042 does (Drizzle emits ENABLE only).
CREATE TABLE "jobs"."job_source_file" (
	"job_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "job_source_file_pkey" PRIMARY KEY("workspace_id","job_id"),
	CONSTRAINT "job_source_file_file_key" UNIQUE("workspace_id","file_id")
);
--> statement-breakpoint
ALTER TABLE "jobs"."job_source_file" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "jobs"."job_source_file" ADD CONSTRAINT "job_source_file_job_fk" FOREIGN KEY ("workspace_id","job_id") REFERENCES "jobs"."job"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "job_source_file_tenant_isolation" ON "jobs"."job_source_file" AS PERMISSIVE FOR ALL TO public USING ("jobs"."job_source_file"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."job_source_file"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "job_source_file_job_scope" ON "jobs"."job_source_file" AS RESTRICTIVE FOR ALL TO public USING (exists (select 1 from "jobs"."job" where "jobs"."job"."id" = "jobs"."job_source_file"."job_id")) WITH CHECK (exists (select 1 from "jobs"."job" where "jobs"."job"."id" = "jobs"."job_source_file"."job_id"));--> statement-breakpoint
ALTER TABLE "jobs"."job_source_file" FORCE ROW LEVEL SECURITY;
