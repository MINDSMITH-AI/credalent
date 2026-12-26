CREATE TABLE "notifications"."broadcast" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"button" text NOT NULL,
	"target" text NOT NULL,
	"kind" text NOT NULL,
	"roles" text[] NOT NULL,
	"scope" text NOT NULL,
	"problem_id" uuid,
	"workspace_ids" uuid[] NOT NULL,
	"service" boolean NOT NULL,
	"send_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"held_at" timestamp with time zone,
	"expected_count" integer NOT NULL,
	"delivered_workspace_ids" uuid[] DEFAULT '{}' NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"seen_count" integer DEFAULT 0 NOT NULL,
	"pressed_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "broadcast_title_check" CHECK (char_length("notifications"."broadcast"."title") between 1 and 60),
	CONSTRAINT "broadcast_body_check" CHECK (char_length("notifications"."broadcast"."body") between 1 and 160),
	CONSTRAINT "broadcast_button_check" CHECK (char_length("notifications"."broadcast"."button") between 1 and 30),
	CONSTRAINT "broadcast_kind_check" CHECK ("notifications"."broadcast"."kind" in ('good_to_know', 'needs_you', 'act_now'))
);
--> statement-breakpoint
CREATE TABLE "notifications"."broadcast_recipient" (
	"broadcast_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "broadcast_recipient_pkey" PRIMARY KEY("broadcast_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "notifications"."rule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"enabled" boolean NOT NULL,
	"wording_id" uuid,
	"enabled_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications"."wording" (
	"id" uuid PRIMARY KEY NOT NULL,
	"rule_key" text NOT NULL,
	"words" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "wording_words_check" CHECK (char_length("notifications"."wording"."words") between 1 and 160)
);
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_notification" ADD COLUMN "wording_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD COLUMN "pressed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD COLUMN "wording_id" uuid;--> statement-breakpoint
CREATE INDEX "broadcast_send_idx" ON "notifications"."broadcast" USING btree ("send_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rule_key" ON "notifications"."rule" USING btree ("key");