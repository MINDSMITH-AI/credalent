CREATE TABLE "candidates"."correction_task" (
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"candidate_ids" uuid[] NOT NULL,
	"description" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"done_by" uuid,
	CONSTRAINT "correction_task_pkey" PRIMARY KEY("workspace_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "candidates"."correction_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "candidates"."pending_correction" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidates"."pending_correction" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "candidates"."privacy_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"token_hash" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"lapses_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"workspace_ids" uuid[] NOT NULL,
	"waiting_ids" uuid[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "privacy_request_kind_check" CHECK ("candidates"."privacy_request"."kind" in ('export', 'correct')),
	CONSTRAINT "privacy_request_status_check" CHECK ("candidates"."privacy_request"."status" in ('waiting', 'verified', 'with_workspace', 'preparing', 'done', 'lapsed', 'closed'))
);
--> statement-breakpoint
CREATE INDEX "pending_correction_account_idx" ON "candidates"."pending_correction" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_request_token_key" ON "candidates"."privacy_request" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_request_open_key" ON "candidates"."privacy_request" USING btree ("account_id","kind") WHERE "candidates"."privacy_request"."status" not in ('done', 'lapsed', 'closed');--> statement-breakpoint
CREATE POLICY "correction_task_tenant_isolation" ON "candidates"."correction_task" AS PERMISSIVE FOR ALL TO public USING ("candidates"."correction_task"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("candidates"."correction_task"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "pending_correction_owner_isolation" ON "candidates"."pending_correction" AS PERMISSIVE FOR ALL TO public USING ("candidates"."pending_correction"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("candidates"."pending_correction"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);