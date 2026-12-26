CREATE TABLE "notifications"."notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"group_key" text NOT NULL,
	"count" integer NOT NULL,
	"job_id" uuid,
	"candidate_id" uuid,
	"ref_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"seen_at" timestamp with time zone,
	"cleared_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	CONSTRAINT "notification_kind_check" CHECK ("notifications"."notification"."kind" in ('good_to_know', 'needs_you', 'act_now')),
	CONSTRAINT "notification_count_check" CHECK ("notifications"."notification"."count" > 0)
);
--> statement-breakpoint
ALTER TABLE "notifications"."notification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_open_group_key" ON "notifications"."notification" USING btree ("workspace_id","user_id","group_key") WHERE "notifications"."notification"."cleared_at" is null and "notifications"."notification"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "notification_user_idx" ON "notifications"."notification" USING btree ("workspace_id","user_id","updated_at");--> statement-breakpoint
CREATE INDEX "notification_candidate_idx" ON "notifications"."notification" USING btree ("workspace_id","candidate_id") WHERE "notifications"."notification"."candidate_id" is not null;--> statement-breakpoint
CREATE POLICY "notification_tenant_isolation" ON "notifications"."notification" AS PERMISSIVE FOR ALL TO public USING ("notifications"."notification"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("notifications"."notification"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
-- Hand-written: drizzle-kit does not emit FORCE (ADR-005).
ALTER TABLE "notifications"."notification" FORCE ROW LEVEL SECURITY;
