CREATE TABLE "candidates"."deletion_confirmation" (
	"workspace_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	CONSTRAINT "deletion_confirmation_pkey" PRIMARY KEY("workspace_id","candidate_id"),
	CONSTRAINT "deletion_confirmation_attempts_check" CHECK ("candidates"."deletion_confirmation"."failed_attempts" between 0 and 5)
);
--> statement-breakpoint
ALTER TABLE "candidates"."deletion_confirmation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "deletion_confirmation_tenant_isolation" ON "candidates"."deletion_confirmation" AS PERMISSIVE FOR ALL TO public USING ("candidates"."deletion_confirmation"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("candidates"."deletion_confirmation"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);