-- AIV-P2-252 (ADR-006 point 2, ADR-012): the AI ledger, each request's counts summed per workspace, UTC day, task, template
-- version and deployment. Counts only: no job, candidate, application, member or text.
-- Edited after generation: FORCE row-level security on the new table (Drizzle emits ENABLE only, ADR-005).
-- Expand only (ADR-004 point 3): a new table the previous image never reads, so it runs on this schema unchanged.
CREATE TABLE "workspaces"."ai_call_day" (
	"workspace_id" uuid NOT NULL,
	"usage_day" date NOT NULL,
	"task" text NOT NULL,
	"template_version" text NOT NULL,
	"deployment" text NOT NULL,
	"requests" bigint DEFAULT 0 NOT NULL,
	"answers" bigint DEFAULT 0 NOT NULL,
	"answered" bigint DEFAULT 0 NOT NULL,
	"rejected_schema" bigint DEFAULT 0 NOT NULL,
	"rejected_citation" bigint DEFAULT 0 NOT NULL,
	"second_asks" bigint DEFAULT 0 NOT NULL,
	"dropped_citations" bigint DEFAULT 0 NOT NULL,
	"wrong_lines" bigint DEFAULT 0 NOT NULL,
	"content_filtered" bigint DEFAULT 0 NOT NULL,
	"budget_refused" bigint DEFAULT 0 NOT NULL,
	"unavailable" bigint DEFAULT 0 NOT NULL,
	"too_long" bigint DEFAULT 0 NOT NULL,
	"fallbacks" bigint DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"cached_input_tokens" bigint DEFAULT 0 NOT NULL,
	"cache_reported_input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_micros" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_call_day_workspace_id_usage_day_task_template_version_deployment_pk" PRIMARY KEY("workspace_id","usage_day","task","template_version","deployment"),
	CONSTRAINT "ai_call_day_counts_check" CHECK (least("workspaces"."ai_call_day"."requests", "workspaces"."ai_call_day"."answers", "workspaces"."ai_call_day"."answered", "workspaces"."ai_call_day"."rejected_schema", "workspaces"."ai_call_day"."rejected_citation", "workspaces"."ai_call_day"."second_asks", "workspaces"."ai_call_day"."dropped_citations", "workspaces"."ai_call_day"."wrong_lines", "workspaces"."ai_call_day"."content_filtered", "workspaces"."ai_call_day"."budget_refused", "workspaces"."ai_call_day"."unavailable", "workspaces"."ai_call_day"."too_long", "workspaces"."ai_call_day"."fallbacks", "workspaces"."ai_call_day"."input_tokens", "workspaces"."ai_call_day"."cached_input_tokens", "workspaces"."ai_call_day"."cache_reported_input_tokens", "workspaces"."ai_call_day"."output_tokens", "workspaces"."ai_call_day"."cost_micros") >= 0),
	CONSTRAINT "ai_call_day_cached_check" CHECK ("workspaces"."ai_call_day"."cached_input_tokens" <= "workspaces"."ai_call_day"."cache_reported_input_tokens" and "workspaces"."ai_call_day"."cache_reported_input_tokens" <= "workspaces"."ai_call_day"."input_tokens")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."ai_call_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."ai_call_day" ADD CONSTRAINT "ai_call_day_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "ai_call_day_tenant_isolation" ON "workspaces"."ai_call_day" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."ai_call_day"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."ai_call_day"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."ai_call_day" FORCE ROW LEVEL SECURITY;
