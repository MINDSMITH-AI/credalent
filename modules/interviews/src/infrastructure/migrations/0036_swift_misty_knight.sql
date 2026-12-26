CREATE TABLE "interviews"."teams_fetches" (
	"workspace_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"status" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "teams_fetches_workspace_id_interview_id_pk" PRIMARY KEY("workspace_id","interview_id"),
	CONSTRAINT "teams_fetches_status_check" CHECK ("interviews"."teams_fetches"."status" in ('waiting', 'received', 'no_consent', 'not_allowed', 'no_transcript', 'access_removed', 'not_shared', 'expired', 'too_long', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "interviews"."teams_fetches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."transcript_lines" ADD COLUMN "speaker" integer;--> statement-breakpoint
ALTER TABLE "interviews"."transcripts" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "interviews"."teams_fetches" ADD CONSTRAINT "teams_fetches_interview_fk" FOREIGN KEY ("workspace_id","interview_id") REFERENCES "interviews"."interview"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transcripts_external_key" ON "interviews"."transcripts" USING btree ("workspace_id","interview_id","external_id") WHERE "interviews"."transcripts"."external_id" is not null;--> statement-breakpoint
CREATE POLICY "teams_fetches_tenant_isolation" ON "interviews"."teams_fetches" AS PERMISSIVE FOR ALL TO public USING ("interviews"."teams_fetches"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."teams_fetches"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);