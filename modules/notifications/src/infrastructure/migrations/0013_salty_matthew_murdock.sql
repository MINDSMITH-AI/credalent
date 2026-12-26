CREATE TABLE "notifications"."choice" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"app_off" text[] NOT NULL,
	"email_off" text[] NOT NULL,
	"quiet" boolean NOT NULL,
	"digest" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "choice_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "choice_app_off_check" CHECK ("notifications"."choice"."app_off" <@ array['evidence', 'approvals', 'interviews', 'candidates', 'support', 'news']::text[]),
	CONSTRAINT "choice_email_off_check" CHECK ("notifications"."choice"."email_off" <@ array['evidence', 'approvals', 'interviews', 'candidates', 'support', 'news']::text[])
);
--> statement-breakpoint
ALTER TABLE "notifications"."choice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "message_needs_you_key" ON "notifications"."message" USING btree ("workspace_id","caused_by") WHERE "notifications"."message"."template" = 'needs-you';--> statement-breakpoint
CREATE POLICY "choice_tenant_isolation" ON "notifications"."choice" AS PERMISSIVE FOR ALL TO public USING ("notifications"."choice"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("notifications"."choice"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
-- Hand-written: drizzle-kit does not emit FORCE (ADR-005).
ALTER TABLE "notifications"."choice" FORCE ROW LEVEL SECURITY;
