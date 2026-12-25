CREATE TABLE "evidence"."code_reading" (
	"workspace_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"competency_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"status" text NOT NULL,
	"commit_sha" text NOT NULL,
	"level" smallint,
	"purpose" text,
	"language" text,
	"findings" jsonb NOT NULL,
	"limit" text,
	"files_read" integer NOT NULL,
	"files_eligible" integer NOT NULL,
	"prompt_version" text,
	"model" text,
	"item_id" uuid,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "code_reading_pkey" PRIMARY KEY("workspace_id","source_id","job_id","competency_id"),
	CONSTRAINT "code_reading_status_check" CHECK ("evidence"."code_reading"."status" in ('pending', 'read', 'not_enough_code', 'failed', 'budget')),
	CONSTRAINT "code_reading_level_check" CHECK ("evidence"."code_reading"."level" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "evidence"."code_reading" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence"."code_reading" ADD CONSTRAINT "code_reading_source_fk" FOREIGN KEY ("workspace_id","source_id","candidate_id") REFERENCES "evidence"."source"("workspace_id","id","candidate_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "code_reading_candidate_job_idx" ON "evidence"."code_reading" USING btree ("workspace_id","candidate_id","job_id");--> statement-breakpoint
CREATE POLICY "code_reading_tenant_isolation" ON "evidence"."code_reading" AS PERMISSIVE FOR ALL TO public USING ("evidence"."code_reading"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."code_reading"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);