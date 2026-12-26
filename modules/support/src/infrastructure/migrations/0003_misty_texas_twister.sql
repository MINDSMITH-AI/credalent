CREATE TABLE "support"."problem" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"fixed_at" timestamp with time zone,
	CONSTRAINT "problem_title_check" CHECK (char_length("support"."problem"."title") between 1 and 100),
	CONSTRAINT "problem_body_check" CHECK (char_length("support"."problem"."body") between 1 and 500),
	CONSTRAINT "problem_subject_check" CHECK ("support"."problem"."subject" in ('broken', 'question', 'account', 'idea')),
	CONSTRAINT "problem_status_check" CHECK ("support"."problem"."status" in ('open', 'fixed')),
	CONSTRAINT "problem_fixed_check" CHECK (("support"."problem"."status" = 'fixed') = ("support"."problem"."fixed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "support"."problem_follower" (
	"workspace_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "problem_follower_workspace_id_problem_id_user_id_pk" PRIMARY KEY("workspace_id","problem_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "support"."problem_follower" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."problem_follower_index" (
	"problem_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	CONSTRAINT "problem_follower_index_problem_id_workspace_id_pk" PRIMARY KEY("problem_id","workspace_id")
);
--> statement-breakpoint
ALTER TABLE "support"."request" ADD COLUMN "problem_id" uuid;--> statement-breakpoint
ALTER TABLE "support"."request_index" ADD COLUMN "problem_id" uuid;--> statement-breakpoint
CREATE INDEX "request_index_problem_idx" ON "support"."request_index" USING btree ("problem_id");--> statement-breakpoint
CREATE POLICY "problem_follower_tenant_isolation" ON "support"."problem_follower" AS PERMISSIVE FOR ALL TO public USING ("support"."problem_follower"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("support"."problem_follower"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- Edited after generation: FORCE row-level security on the workspace-owned table (ADR-005). problem and
-- problem_follower_index are platform tables with no personal data and no policy.
ALTER TABLE "support"."problem_follower" FORCE ROW LEVEL SECURITY;
