CREATE TABLE "intake"."channel_arrivals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"external_id" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"file_id" uuid,
	"sha256" text NOT NULL,
	"file_name" text,
	"file_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"source_id" uuid,
	CONSTRAINT "channel_arrivals_external_key" UNIQUE("workspace_id","channel","external_id"),
	CONSTRAINT "channel_arrivals_channel_check" CHECK ("intake"."channel_arrivals"."channel" in ('email', 'api', 'outlook')),
	CONSTRAINT "channel_arrivals_status_check" CHECK ("intake"."channel_arrivals"."status" in ('waiting', 'filed', 'review', 'dismissed')),
	CONSTRAINT "channel_arrivals_reason_check" CHECK (("intake"."channel_arrivals"."status" <> 'review' or "intake"."channel_arrivals"."reason" is not null) and ("intake"."channel_arrivals"."reason" is null or "intake"."channel_arrivals"."reason" in ('file_type', 'file_too_large', 'file_empty', 'file_rejected', 'daily_limit', 'not_filed')))
);
--> statement-breakpoint
ALTER TABLE "intake"."channel_arrivals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "intake"."channel_switches" (
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"enabled" boolean NOT NULL,
	"confirmed_by" uuid NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"wording_key" text NOT NULL,
	"wording_version" text NOT NULL,
	CONSTRAINT "channel_switches_pkey" PRIMARY KEY("workspace_id","job_id","channel"),
	CONSTRAINT "channel_switches_channel_check" CHECK ("intake"."channel_switches"."channel" in ('email', 'api', 'outlook'))
);
--> statement-breakpoint
ALTER TABLE "intake"."channel_switches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."application_source" DROP CONSTRAINT "application_source_source_check";--> statement-breakpoint
CREATE INDEX "channel_arrivals_job_idx" ON "intake"."channel_arrivals" USING btree ("workspace_id","job_id","status");--> statement-breakpoint
CREATE INDEX "channel_arrivals_accepted_idx" ON "intake"."channel_arrivals" USING btree ("workspace_id","job_id","accepted_at");--> statement-breakpoint
CREATE INDEX "channel_arrivals_file_idx" ON "intake"."channel_arrivals" USING btree ("workspace_id","file_id");--> statement-breakpoint
ALTER TABLE "intake"."application_source" ADD CONSTRAINT "application_source_source_check" CHECK ("intake"."application_source"."source" in ('linkedin', 'careers_page', 'referral', 'email', 'whatsapp', 'recruiter', 'spreadsheet', 'invited', 'api', 'outlook'));--> statement-breakpoint
CREATE POLICY "channel_arrivals_tenant_isolation" ON "intake"."channel_arrivals" AS PERMISSIVE FOR ALL TO public USING ("intake"."channel_arrivals"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."channel_arrivals"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "channel_switches_tenant_isolation" ON "intake"."channel_switches" AS PERMISSIVE FOR ALL TO public USING ("intake"."channel_switches"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."channel_switches"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);