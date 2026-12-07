CREATE TABLE "candidate_accounts"."guest_application" (
	"guest_key" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"workspace_candidate_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"granted_at" timestamp with time zone NOT NULL,
	"text_version" text NOT NULL,
	CONSTRAINT "guest_application_pkey" PRIMARY KEY("guest_key","workspace_id","workspace_candidate_id","job_id")
);
--> statement-breakpoint
ALTER TABLE "candidate_accounts"."guest_application" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "guest_application_owner_isolation" ON "candidate_accounts"."guest_application" AS PERMISSIVE FOR ALL TO public USING ("candidate_accounts"."guest_application"."guest_key" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("candidate_accounts"."guest_application"."guest_key" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);