CREATE TABLE "intake"."outlook_links" (
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"folder_id" text NOT NULL,
	"folder_name" text NOT NULL,
	"linked_at" timestamp with time zone NOT NULL,
	"cursor" text,
	"total_emails" integer NOT NULL,
	"processed_emails" integer NOT NULL,
	"imported_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"problem" text,
	CONSTRAINT "outlook_links_pkey" PRIMARY KEY("workspace_id","job_id"),
	CONSTRAINT "outlook_links_problem_check" CHECK ("intake"."outlook_links"."problem" in ('reconnect', 'folder_gone', 'unreachable'))
);
--> statement-breakpoint
ALTER TABLE "intake"."outlook_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "outlook_links_tenant_isolation" ON "intake"."outlook_links" AS PERMISSIVE FOR ALL TO public USING ("intake"."outlook_links"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."outlook_links"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "outlook_links_job_scope" ON "intake"."outlook_links" AS RESTRICTIVE FOR ALL TO "aivera_app" USING (coalesce(nullif(current_setting('app.job_scope', true), ''), 'all') = 'all' or exists (select 1 from jobs.job j where j.id = "intake"."outlook_links"."job_id")) WITH CHECK (coalesce(nullif(current_setting('app.job_scope', true), ''), 'all') = 'all' or exists (select 1 from jobs.job j where j.id = "intake"."outlook_links"."job_id"));