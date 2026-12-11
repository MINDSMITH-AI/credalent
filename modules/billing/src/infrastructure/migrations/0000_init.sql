CREATE SCHEMA "billing";
--> statement-breakpoint
CREATE TABLE "billing"."subscription" (
	"candidate_account_id" uuid PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"status" text NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"stripe_customer_id" text,
	"stripe_subscription_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "subscription_plan_check" CHECK ("billing"."subscription"."plan" in ('free', 'plus')),
	CONSTRAINT "subscription_status_check" CHECK ("billing"."subscription"."status" in ('active', 'cancel_at_period_end', 'ended'))
);
--> statement-breakpoint
ALTER TABLE "billing"."subscription" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "subscription_owner_isolation" ON "billing"."subscription" AS PERMISSIVE FOR ALL TO public USING ("billing"."subscription"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("billing"."subscription"."candidate_account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);