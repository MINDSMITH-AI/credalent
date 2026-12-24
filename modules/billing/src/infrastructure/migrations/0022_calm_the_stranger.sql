-- AIV-P5-079: an operator ends a workspace subscription on a day. Existing rows stay 'active' with no end day.
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "ends_on" date;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD CONSTRAINT "workspace_subscription_status_check" CHECK ("billing"."workspace_subscription"."status" in ('active', 'ended'));--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD CONSTRAINT "workspace_subscription_ends_on_check" CHECK (("billing"."workspace_subscription"."status" = 'ended') = ("billing"."workspace_subscription"."ends_on" is not null));