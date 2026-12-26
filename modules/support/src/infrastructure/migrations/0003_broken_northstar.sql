CREATE TABLE "support"."candidate_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"key" uuid NOT NULL,
	"body" text,
	"created_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	"account_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	CONSTRAINT "candidate_message_kind_check" CHECK ("support"."candidate_message"."kind" in ('member', 'team', 'note')),
	CONSTRAINT "candidate_message_removed_check" CHECK (("support"."candidate_message"."body" is null) = ("support"."candidate_message"."removed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "support"."candidate_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."candidate_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"number" bigint DEFAULT nextval('support.request_number') NOT NULL,
	"asker_user_id" uuid NOT NULL,
	"request_key" uuid NOT NULL,
	"subject" text NOT NULL,
	"title" text,
	"body" text,
	"stuck" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"waiting" boolean DEFAULT false NOT NULL,
	"assignee_user_id" uuid,
	"problem_id" uuid,
	"due_at" timestamp with time zone NOT NULL,
	"first_answered_at" timestamp with time zone,
	"team_replies" integer DEFAULT 0 NOT NULL,
	"rating" text,
	"rated_at" timestamp with time zone,
	"context" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"fixed_at" timestamp with time zone,
	"account_id" uuid NOT NULL,
	CONSTRAINT "candidate_request_subject_check" CHECK ("support"."candidate_request"."subject" in ('broken', 'question', 'account', 'idea')),
	CONSTRAINT "candidate_request_stuck_check" CHECK ("support"."candidate_request"."stuck" in ('stuck', 'slow', 'no_hurry')),
	CONSTRAINT "candidate_request_status_check" CHECK ("support"."candidate_request"."status" in ('received', 'working', 'fixed', 'closed')),
	CONSTRAINT "candidate_request_rating_check" CHECK ("support"."candidate_request"."rating" in ('poor', 'fine', 'great')),
	CONSTRAINT "candidate_request_closed_check" CHECK (("support"."candidate_request"."status" = 'closed') = ("support"."candidate_request"."closed_at" is not null)),
	CONSTRAINT "candidate_request_fixed_check" CHECK (("support"."candidate_request"."status" = 'fixed') = ("support"."candidate_request"."fixed_at" is not null)),
	CONSTRAINT "candidate_request_removed_check" CHECK (("support"."candidate_request"."title" is null) = ("support"."candidate_request"."body" is null))
);
--> statement-breakpoint
ALTER TABLE "support"."candidate_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."problem" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"fixed_at" timestamp with time zone,
	CONSTRAINT "problem_title_check" CHECK (char_length("support"."problem"."title") between 1 and 100),
	CONSTRAINT "problem_body_check" CHECK (char_length("support"."problem"."body") between 1 and 500),
	CONSTRAINT "problem_subject_check" CHECK ("support"."problem"."subject" in ('broken', 'question', 'account', 'idea')),
	CONSTRAINT "problem_status_check" CHECK ("support"."problem"."status" in ('open', 'fixed')),
	CONSTRAINT "problem_fixed_check" CHECK (("support"."problem"."status" = 'fixed') = ("support"."problem"."fixed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "support"."problem_follower" (
	"workspace_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "problem_follower_workspace_id_problem_id_user_id_pk" PRIMARY KEY("workspace_id","problem_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "support"."problem_follower" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."problem_follower_index" (
	"problem_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	CONSTRAINT "problem_follower_index_problem_id_workspace_id_pk" PRIMARY KEY("problem_id","workspace_id")
);
--> statement-breakpoint
ALTER TABLE "support"."request_index" ALTER COLUMN "workspace_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "support"."request" ADD COLUMN "problem_id" uuid;--> statement-breakpoint
ALTER TABLE "support"."request_index" ADD COLUMN "candidate_account_id" uuid;--> statement-breakpoint
ALTER TABLE "support"."request_index" ADD COLUMN "problem_id" uuid;--> statement-breakpoint
ALTER TABLE "support"."candidate_message" ADD CONSTRAINT "candidate_message_request_id_candidate_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "support"."candidate_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_message_key_key" ON "support"."candidate_message" USING btree ("request_id","author_user_id","key");--> statement-breakpoint
CREATE INDEX "candidate_message_request_idx" ON "support"."candidate_message" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_request_number_key" ON "support"."candidate_request" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_request_key_key" ON "support"."candidate_request" USING btree ("account_id","request_key");--> statement-breakpoint
CREATE INDEX "candidate_request_asked_idx" ON "support"."candidate_request" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "request_index_problem_idx" ON "support"."request_index" USING btree ("problem_id");--> statement-breakpoint
ALTER TABLE "support"."request_index" ADD CONSTRAINT "request_index_owner_check" CHECK (num_nonnulls("support"."request_index"."workspace_id", "support"."request_index"."candidate_account_id") = 1);--> statement-breakpoint
CREATE POLICY "candidate_message_owner_isolation" ON "support"."candidate_message" AS PERMISSIVE FOR ALL TO public USING ("support"."candidate_message"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("support"."candidate_message"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "candidate_request_owner_isolation" ON "support"."candidate_request" AS PERMISSIVE FOR ALL TO public USING ("support"."candidate_request"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("support"."candidate_request"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "problem_follower_tenant_isolation" ON "support"."problem_follower" AS PERMISSIVE FOR ALL TO public USING ("support"."problem_follower"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("support"."problem_follower"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);