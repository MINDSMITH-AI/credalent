CREATE TABLE "interviews"."pending_interviewers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"invitation_id" uuid NOT NULL,
	"added_by" uuid NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pending_interviewers_round_invitation_key" UNIQUE("workspace_id","application_id","round","invitation_id")
);
--> statement-breakpoint
ALTER TABLE "interviews"."pending_interviewers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."pending_interviewers" ADD CONSTRAINT "pending_interviewers_interview_fk" FOREIGN KEY ("workspace_id","interview_id") REFERENCES "interviews"."interview"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_interviewers_invitation_idx" ON "interviews"."pending_interviewers" USING btree ("workspace_id","invitation_id");--> statement-breakpoint
CREATE POLICY "pending_interviewers_tenant_isolation" ON "interviews"."pending_interviewers" AS PERMISSIVE FOR ALL TO public USING ("interviews"."pending_interviewers"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."pending_interviewers"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);