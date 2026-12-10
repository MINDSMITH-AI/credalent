CREATE TABLE "interviews"."live_task_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"competency_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scenario" text NOT NULL,
	"ai_policy" text NOT NULL,
	"minutes" integer NOT NULL,
	"token_hash" text NOT NULL,
	"status" text NOT NULL,
	"revealed_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"closes_at" timestamp with time zone NOT NULL,
	"extra_minutes" integer DEFAULT 0 NOT NULL,
	"time_requested_at" timestamp with time zone,
	"answer" text DEFAULT '' NOT NULL,
	"answer_format" text DEFAULT 'text' NOT NULL,
	"disclosure" text DEFAULT '' NOT NULL,
	CONSTRAINT "live_task_attempt_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "live_task_attempt_token_hash_check" CHECK ("interviews"."live_task_attempt"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "live_task_attempt_status_check" CHECK ("interviews"."live_task_attempt"."status" in ('revealed', 'opened', 'submitted', 'closed')),
	CONSTRAINT "live_task_attempt_ai_policy_check" CHECK ("interviews"."live_task_attempt"."ai_policy" in ('allowed_with_disclosure', 'not_allowed')),
	CONSTRAINT "live_task_attempt_format_check" CHECK ("interviews"."live_task_attempt"."answer_format" in ('text', 'code')),
	CONSTRAINT "live_task_attempt_minutes_check" CHECK ("interviews"."live_task_attempt"."minutes" between 5 and 20 and "interviews"."live_task_attempt"."extra_minutes" >= 0),
	CONSTRAINT "live_task_attempt_answer_check" CHECK (char_length("interviews"."live_task_attempt"."answer") <= 20000),
	CONSTRAINT "live_task_attempt_disclosure_check" CHECK (char_length("interviews"."live_task_attempt"."disclosure") <= 1000),
	CONSTRAINT "live_task_attempt_times_check" CHECK (("interviews"."live_task_attempt"."status" = 'revealed') = ("interviews"."live_task_attempt"."opened_at" is null) or "interviews"."live_task_attempt"."status" = 'closed'),
	CONSTRAINT "live_task_attempt_submitted_check" CHECK ("interviews"."live_task_attempt"."submitted_at" is null or "interviews"."live_task_attempt"."opened_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "interviews"."live_task_attempt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interviews"."live_task_library" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scenario" text NOT NULL,
	"ai_policy" text NOT NULL,
	"minutes" integer NOT NULL,
	"competency_name" text NOT NULL,
	"source_job_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "live_task_library_ai_policy_check" CHECK ("interviews"."live_task_library"."ai_policy" in ('allowed_with_disclosure', 'not_allowed')),
	CONSTRAINT "live_task_library_minutes_check" CHECK ("interviews"."live_task_library"."minutes" between 5 and 20),
	CONSTRAINT "live_task_library_title_check" CHECK (char_length("interviews"."live_task_library"."title") between 1 and 120),
	CONSTRAINT "live_task_library_scenario_check" CHECK (char_length("interviews"."live_task_library"."scenario") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "interviews"."live_task_library" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."live_task_attempt" ADD CONSTRAINT "live_task_attempt_interview_fk" FOREIGN KEY ("workspace_id","interview_id") REFERENCES "interviews"."interview"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_task_attempt_interview_idx" ON "interviews"."live_task_attempt" USING btree ("workspace_id","interview_id","revealed_at");--> statement-breakpoint
CREATE INDEX "live_task_library_workspace_idx" ON "interviews"."live_task_library" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE POLICY "live_task_attempt_tenant_isolation" ON "interviews"."live_task_attempt" AS PERMISSIVE FOR ALL TO public USING ("interviews"."live_task_attempt"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."live_task_attempt"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "live_task_attempt_public_read" ON "interviews"."live_task_attempt" AS PERMISSIVE FOR SELECT TO public USING (current_user = 'aivera_public' and "interviews"."live_task_attempt"."token_hash" = nullif(current_setting('app.live_task_token_hash', true), ''));--> statement-breakpoint
CREATE POLICY "live_task_library_tenant_isolation" ON "interviews"."live_task_library" AS PERMISSIVE FOR ALL TO public USING ("interviews"."live_task_library"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."live_task_library"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);