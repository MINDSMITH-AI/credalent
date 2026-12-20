CREATE TABLE "evidence"."kept_read" (
	"workspace_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"address" text NOT NULL,
	"input" jsonb NOT NULL,
	"kept_at" timestamp with time zone NOT NULL,
	CONSTRAINT "kept_read_pkey" PRIMARY KEY("workspace_id","candidate_id","kind","address")
);
--> statement-breakpoint
ALTER TABLE "evidence"."kept_read" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence"."mapping_failure" DROP CONSTRAINT "mapping_failure_reason_check";--> statement-breakpoint
ALTER TABLE "evidence"."mapping_failure" ADD CONSTRAINT "mapping_failure_reason_check" CHECK ("evidence"."mapping_failure"."reason" in ('failed', 'refused', 'budget'));--> statement-breakpoint
CREATE POLICY "kept_read_tenant_isolation" ON "evidence"."kept_read" AS PERMISSIVE FOR ALL TO public USING ("evidence"."kept_read"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."kept_read"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);