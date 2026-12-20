CREATE TABLE "assessment"."match_check" (
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"state" text NOT NULL,
	"signature" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "match_check_workspace_id_job_id_candidate_id_pk" PRIMARY KEY("workspace_id","job_id","candidate_id"),
	CONSTRAINT "match_check_state_check" CHECK ("assessment"."match_check"."state" in ('waiting', 'queued', 'checked', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "assessment"."match_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment"."match_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"started_by" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"stopped" text,
	CONSTRAINT "match_run_stopped_check" CHECK ("assessment"."match_run"."stopped" in ('budget', 'changed'))
);
--> statement-breakpoint
ALTER TABLE "assessment"."match_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessment"."match_check" ADD CONSTRAINT "match_check_run_id_match_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "assessment"."match_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_check_run_idx" ON "assessment"."match_check" USING btree ("workspace_id","run_id","state","candidate_id");--> statement-breakpoint
CREATE INDEX "match_check_candidate_idx" ON "assessment"."match_check" USING btree ("workspace_id","candidate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "match_run_active_idx" ON "assessment"."match_run" USING btree ("workspace_id","job_id") WHERE "assessment"."match_run"."finished_at" is null;--> statement-breakpoint
CREATE INDEX "match_run_job_idx" ON "assessment"."match_run" USING btree ("workspace_id","job_id","started_at");--> statement-breakpoint
CREATE POLICY "match_check_tenant_isolation" ON "assessment"."match_check" AS PERMISSIVE FOR ALL TO public USING ("assessment"."match_check"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("assessment"."match_check"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "match_run_tenant_isolation" ON "assessment"."match_run" AS PERMISSIVE FOR ALL TO public USING ("assessment"."match_run"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("assessment"."match_run"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);