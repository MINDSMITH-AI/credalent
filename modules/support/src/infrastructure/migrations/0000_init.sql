CREATE SCHEMA "support";
--> statement-breakpoint
CREATE SEQUENCE "support"."request_number" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1000 CACHE 1;--> statement-breakpoint
CREATE TABLE "support"."message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"key" uuid NOT NULL,
	"body" text,
	"created_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "message_kind_check" CHECK ("support"."message"."kind" in ('member', 'team', 'note')),
	CONSTRAINT "message_removed_check" CHECK (("support"."message"."body" is null) = ("support"."message"."removed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "support"."message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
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
	CONSTRAINT "request_subject_check" CHECK ("support"."request"."subject" in ('broken', 'question', 'account', 'idea')),
	CONSTRAINT "request_stuck_check" CHECK ("support"."request"."stuck" in ('stuck', 'slow', 'no_hurry')),
	CONSTRAINT "request_status_check" CHECK ("support"."request"."status" in ('received', 'working', 'fixed', 'closed')),
	CONSTRAINT "request_rating_check" CHECK ("support"."request"."rating" in ('poor', 'fine', 'great')),
	CONSTRAINT "request_closed_check" CHECK (("support"."request"."status" = 'closed') = ("support"."request"."closed_at" is not null)),
	CONSTRAINT "request_fixed_check" CHECK (("support"."request"."status" = 'fixed') = ("support"."request"."fixed_at" is not null)),
	CONSTRAINT "request_removed_check" CHECK (("support"."request"."title" is null) = ("support"."request"."body" is null))
);
--> statement-breakpoint
ALTER TABLE "support"."request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support"."request_index" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" text NOT NULL,
	"waiting" boolean NOT NULL,
	"assignee_user_id" uuid,
	"due_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"first_answered_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"fixed_at" timestamp with time zone,
	"team_replies" integer NOT NULL,
	"rating" text,
	"rated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "support"."message" ADD CONSTRAINT "message_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "support"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_key_key" ON "support"."message" USING btree ("request_id","author_user_id","key");--> statement-breakpoint
CREATE INDEX "message_request_idx" ON "support"."message" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "request_number_key" ON "support"."request" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "request_key_key" ON "support"."request" USING btree ("workspace_id","asker_user_id","request_key");--> statement-breakpoint
CREATE INDEX "request_asker_idx" ON "support"."request" USING btree ("workspace_id","asker_user_id","updated_at");--> statement-breakpoint
CREATE INDEX "request_index_status_idx" ON "support"."request_index" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "request_index_workspace_idx" ON "support"."request_index" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE POLICY "message_tenant_isolation" ON "support"."message" AS PERMISSIVE FOR ALL TO public USING ("support"."message"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("support"."message"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "request_tenant_isolation" ON "support"."request" AS PERMISSIVE FOR ALL TO public USING ("support"."request"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("support"."request"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);