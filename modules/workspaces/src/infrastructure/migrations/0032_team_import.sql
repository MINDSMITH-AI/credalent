-- AIV-P2-210, AIV-P2-211 "Add many at once": the workspace's one list of new people and its rows, and the module's first
-- outbox and inbox (one TeamInvitationRequested.v1 per row). Expand only (ADR-004 point 3): four new tables, which the
-- previous image never reads.
CREATE TABLE "workspaces"."inbox" (
	"consumer" text NOT NULL,
	"message_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"handled_at" timestamp with time zone NOT NULL,
	CONSTRAINT "inbox_consumer_message_id_pk" PRIMARY KEY("consumer","message_id")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."inbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."outbox" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"correlation_id" text,
	"dedupe_key" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "outbox_workspace_dedupe_key" UNIQUE("workspace_id","dedupe_key")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."team_import" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"kept_since" timestamp with time zone NOT NULL,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"sent_total" integer DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"emails" jsonb,
	"asked_places" integer,
	CONSTRAINT "team_import_file_name_check" CHECK (char_length("workspaces"."team_import"."file_name") <= 200)
);
--> statement-breakpoint
ALTER TABLE "workspaces"."team_import" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."team_import_row" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"group_name" text NOT NULL,
	"sending" boolean DEFAULT false NOT NULL,
	"not_sent" text,
	CONSTRAINT "team_import_row_length_check" CHECK (char_length("workspaces"."team_import_row"."name") <= 200 and char_length("workspaces"."team_import_row"."email") <= 320 and char_length("workspaces"."team_import_row"."role") <= 100 and char_length("workspaces"."team_import_row"."group_name") <= 100),
	CONSTRAINT "team_import_row_not_sent_check" CHECK ("workspaces"."team_import_row"."not_sent" in ('check', 'places', 'sender', 'paused', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."team_import_row" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."team_import" ADD CONSTRAINT "team_import_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."team_import_row" ADD CONSTRAINT "team_import_row_workspace_id_team_import_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."team_import"("workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbox_unsent_idx" ON "workspaces"."outbox" USING btree ("next_attempt_at") WHERE "workspaces"."outbox"."sent_at" is null;--> statement-breakpoint
CREATE INDEX "team_import_row_order_idx" ON "workspaces"."team_import_row" USING btree ("workspace_id","position");--> statement-breakpoint
CREATE POLICY "inbox_tenant_isolation" ON "workspaces"."inbox" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "outbox_relay_read" ON "workspaces"."outbox" AS PERMISSIVE FOR SELECT TO "aivera_relay" USING (true);--> statement-breakpoint
CREATE POLICY "outbox_relay_mark" ON "workspaces"."outbox" AS PERMISSIVE FOR UPDATE TO "aivera_relay" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "outbox_tenant_isolation" ON "workspaces"."outbox" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."outbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."outbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "team_import_tenant_isolation" ON "workspaces"."team_import" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."team_import"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."team_import"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "team_import_row_tenant_isolation" ON "workspaces"."team_import_row" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."team_import_row"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."team_import_row"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "workspaces"."team_import" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."team_import_row" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."inbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- The outbox grants of packages/db/src/outbox.ts: the app writes and reads its own workspace's events only; the relay
-- reads every workspace's events and may change only the delivery columns.
ALTER TABLE "workspaces"."outbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "workspaces"."outbox" FROM aivera_app;--> statement-breakpoint
GRANT USAGE ON SCHEMA "workspaces" TO aivera_relay;--> statement-breakpoint
GRANT SELECT, UPDATE (attempts, next_attempt_at, sent_at) ON "workspaces"."outbox" TO aivera_relay;
