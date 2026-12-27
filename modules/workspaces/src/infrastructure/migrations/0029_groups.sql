-- AIV-P2-214, AIV-P2-215 (ADR-029 point 11): groups of people, clients and jobs, and a recruiter's choice for one job.
-- Edited after generation: FORCE row-level security on the new tables (Drizzle emits ENABLE only, ADR-005).
-- Expand only (ADR-004 point 3): new tables, which the previous image never reads.
CREATE TABLE "workspaces"."recruiter_job" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"choice" text NOT NULL,
	"set_by" uuid NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiter_job_workspace_id_user_id_job_id_pk" PRIMARY KEY("workspace_id","user_id","job_id"),
	CONSTRAINT "recruiter_job_choice_check" CHECK ("workspaces"."recruiter_job"."choice" in ('hidden', 'look', 'work'))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."recruiter_job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."work_group" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_group_workspace_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "work_group_name_check" CHECK (char_length(btrim("workspaces"."work_group"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "workspaces"."work_group" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."work_group_client" (
	"workspace_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	CONSTRAINT "work_group_client_workspace_id_client_id_pk" PRIMARY KEY("workspace_id","client_id")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_client" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."work_group_job" (
	"workspace_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	CONSTRAINT "work_group_job_workspace_id_job_id_pk" PRIMARY KEY("workspace_id","job_id")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."work_group_member" (
	"workspace_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"leader" boolean DEFAULT false NOT NULL,
	CONSTRAINT "work_group_member_workspace_id_group_id_user_id_pk" PRIMARY KEY("workspace_id","group_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."recruiter_job" ADD CONSTRAINT "recruiter_job_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."recruiter_job" ADD CONSTRAINT "recruiter_job_workspace_id_user_id_member_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "workspaces"."member"("workspace_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group" ADD CONSTRAINT "work_group_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_client" ADD CONSTRAINT "work_group_client_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_client" ADD CONSTRAINT "work_group_client_workspace_id_group_id_work_group_workspace_id_id_fk" FOREIGN KEY ("workspace_id","group_id") REFERENCES "workspaces"."work_group"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_client" ADD CONSTRAINT "work_group_client_workspace_id_client_id_client_workspace_id_id_fk" FOREIGN KEY ("workspace_id","client_id") REFERENCES "workspaces"."client"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_job" ADD CONSTRAINT "work_group_job_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_job" ADD CONSTRAINT "work_group_job_workspace_id_group_id_work_group_workspace_id_id_fk" FOREIGN KEY ("workspace_id","group_id") REFERENCES "workspaces"."work_group"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_member" ADD CONSTRAINT "work_group_member_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_member" ADD CONSTRAINT "work_group_member_workspace_id_group_id_work_group_workspace_id_id_fk" FOREIGN KEY ("workspace_id","group_id") REFERENCES "workspaces"."work_group"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_member" ADD CONSTRAINT "work_group_member_workspace_id_user_id_member_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "workspaces"."member"("workspace_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_group_workspace_name_idx" ON "workspaces"."work_group" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "work_group_client_group_idx" ON "workspaces"."work_group_client" USING btree ("workspace_id","group_id");--> statement-breakpoint
CREATE INDEX "work_group_job_group_idx" ON "workspaces"."work_group_job" USING btree ("workspace_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_group_member_leader_idx" ON "workspaces"."work_group_member" USING btree ("workspace_id","group_id") WHERE "workspaces"."work_group_member"."leader";--> statement-breakpoint
CREATE INDEX "work_group_member_user_idx" ON "workspaces"."work_group_member" USING btree ("workspace_id","user_id");--> statement-breakpoint
CREATE POLICY "recruiter_job_tenant_isolation" ON "workspaces"."recruiter_job" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."recruiter_job"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."recruiter_job"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "work_group_tenant_isolation" ON "workspaces"."work_group" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."work_group"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."work_group"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "work_group_client_tenant_isolation" ON "workspaces"."work_group_client" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."work_group_client"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."work_group_client"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "work_group_job_tenant_isolation" ON "workspaces"."work_group_job" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."work_group_job"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."work_group_job"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "work_group_member_tenant_isolation" ON "workspaces"."work_group_member" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."work_group_member"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."work_group_member"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."recruiter_job" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_client" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_job" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."work_group_member" FORCE ROW LEVEL SECURITY;
