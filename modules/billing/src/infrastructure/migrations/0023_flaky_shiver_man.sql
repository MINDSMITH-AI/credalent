CREATE TABLE "billing"."outbox" (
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
	"candidate_account_id" uuid DEFAULT nullif(current_setting('app.candidate_account_id', true), '')::uuid NOT NULL,
	CONSTRAINT "outbox_workspace_dedupe_key" UNIQUE("workspace_id","dedupe_key")
);
--> statement-breakpoint
ALTER TABLE "billing"."outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."stripe_events" (
	"id" text PRIMARY KEY NOT NULL,
	"candidate_account_id" uuid NOT NULL,
	"received_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing"."stripe_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing"."subscription" DROP CONSTRAINT "subscription_status_check";--> statement-breakpoint
ALTER TABLE "billing"."subscription" ADD COLUMN "checkout_id" uuid;--> statement-breakpoint
ALTER TABLE "billing"."subscription" ADD COLUMN "checkout_session_id" text;--> statement-breakpoint
CREATE INDEX "outbox_unsent_idx" ON "billing"."outbox" USING btree ("next_attempt_at") WHERE "billing"."outbox"."sent_at" is null;--> statement-breakpoint
ALTER TABLE "billing"."subscription" ADD CONSTRAINT "subscription_status_check" CHECK ("billing"."subscription"."status" in ('pending', 'active', 'cancel_at_period_end', 'past_due', 'ended'));--> statement-breakpoint
CREATE POLICY "outbox_relay_read" ON "billing"."outbox" AS PERMISSIVE FOR SELECT TO "aivera_relay" USING (true);--> statement-breakpoint
CREATE POLICY "outbox_relay_mark" ON "billing"."outbox" AS PERMISSIVE FOR UPDATE TO "aivera_relay" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "outbox_account_isolation" ON "billing"."outbox" AS PERMISSIVE FOR ALL TO public USING ("billing"."outbox"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("billing"."outbox"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "stripe_events_owner_isolation" ON "billing"."stripe_events" AS PERMISSIVE FOR ALL TO public USING ("billing"."stripe_events"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("billing"."stripe_events"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);