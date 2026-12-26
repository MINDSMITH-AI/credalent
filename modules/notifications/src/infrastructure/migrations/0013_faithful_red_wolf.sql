CREATE TABLE "notifications"."candidate_choice" (
	"account_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"email" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "candidate_choice_pkey" PRIMARY KEY("account_id","subject")
);
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_choice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications"."candidate_inbox" (
	"account_id" uuid PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications"."candidate_mute" (
	"workspace_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"subject" text NOT NULL,
	CONSTRAINT "candidate_mute_pkey" PRIMARY KEY("workspace_id","candidate_id","subject")
);
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_mute" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications"."candidate_notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"key" text NOT NULL,
	"subject" text NOT NULL,
	"kind" text NOT NULL,
	"application_id" uuid,
	"ref_id" uuid,
	"version" text NOT NULL,
	"changed" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"seen_at" timestamp with time zone,
	"cleared_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_notification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_notification_key" ON "notifications"."candidate_notification" USING btree ("account_id","key");--> statement-breakpoint
CREATE POLICY "candidate_choice_owner_isolation" ON "notifications"."candidate_choice" AS PERMISSIVE FOR ALL TO public USING ("notifications"."candidate_choice"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("notifications"."candidate_choice"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "candidate_mute_tenant_isolation" ON "notifications"."candidate_mute" AS PERMISSIVE FOR ALL TO public USING ("notifications"."candidate_mute"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("notifications"."candidate_mute"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "candidate_notification_owner_isolation" ON "notifications"."candidate_notification" AS PERMISSIVE FOR ALL TO public USING ("notifications"."candidate_notification"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("notifications"."candidate_notification"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);