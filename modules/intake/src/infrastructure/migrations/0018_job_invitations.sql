CREATE TABLE "intake"."job_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	CONSTRAINT "job_invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "job_invitations_answer_check" CHECK (("intake"."job_invitations"."answer" is null) = ("intake"."job_invitations"."answered_at" is null) and ("intake"."job_invitations"."answer" is null or "intake"."job_invitations"."answer" in ('accepted', 'declined', 'replaced')))
);
--> statement-breakpoint
ALTER TABLE "intake"."job_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."application_source" DROP CONSTRAINT "application_source_source_check";--> statement-breakpoint
CREATE UNIQUE INDEX "job_invitations_open_key" ON "intake"."job_invitations" USING btree ("workspace_id","person_id","job_id") WHERE "intake"."job_invitations"."answer" is null;--> statement-breakpoint
ALTER TABLE "intake"."application_source" ADD CONSTRAINT "application_source_source_check" CHECK ("intake"."application_source"."source" in ('linkedin', 'careers_page', 'referral', 'email', 'whatsapp', 'recruiter', 'spreadsheet', 'invited'));--> statement-breakpoint
CREATE POLICY "job_invitations_tenant_isolation" ON "intake"."job_invitations" AS PERMISSIVE FOR ALL TO public USING ("intake"."job_invitations"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."job_invitations"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);