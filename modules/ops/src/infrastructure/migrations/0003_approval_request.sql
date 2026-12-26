CREATE TABLE "ops"."approval_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"action" text NOT NULL,
	"input" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"asked_by" uuid NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_by" uuid,
	"decision" text,
	"decided_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	CONSTRAINT "approval_request_two_people" CHECK ("ops"."approval_request"."decided_by" is null or "ops"."approval_request"."decided_by" <> "ops"."approval_request"."asked_by"),
	CONSTRAINT "approval_request_decision_check" CHECK ("ops"."approval_request"."decision" in ('agreed', 'refused', 'expired')),
	CONSTRAINT "approval_request_decided_whole" CHECK (("ops"."approval_request"."decision" is null) = ("ops"."approval_request"."decided_at" is null) and ("ops"."approval_request"."decided_by" is not null) = ("ops"."approval_request"."decision" is not null and "ops"."approval_request"."decision" <> 'expired')),
	CONSTRAINT "approval_request_used_when_agreed" CHECK (("ops"."approval_request"."used_at" is not null) = ("ops"."approval_request"."decision" is not distinct from 'agreed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "approval_request_open_idx" ON "ops"."approval_request" USING btree ("action","input_hash") WHERE "ops"."approval_request"."decision" is null;