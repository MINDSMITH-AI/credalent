CREATE TABLE "billing"."workspace_subscription" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_key" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"members" integer NOT NULL,
	"period" text NOT NULL,
	"starts_on" date NOT NULL,
	"payment" text NOT NULL,
	"vat_version_id" uuid NOT NULL,
	"vat_rate_bp" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workspace_subscription_request_key_key" UNIQUE("request_key"),
	CONSTRAINT "workspace_subscription_workspace_key" UNIQUE("workspace_id"),
	CONSTRAINT "workspace_subscription_members_check" CHECK ("billing"."workspace_subscription"."members" between 1 and 10000),
	CONSTRAINT "workspace_subscription_period_check" CHECK ("billing"."workspace_subscription"."period" in ('monthly', 'yearly')),
	CONSTRAINT "workspace_subscription_payment_check" CHECK ("billing"."workspace_subscription"."payment" in ('invoice')),
	CONSTRAINT "workspace_subscription_vat_check" CHECK ("billing"."workspace_subscription"."vat_rate_bp" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD CONSTRAINT "workspace_subscription_plan_id_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "billing"."plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD CONSTRAINT "workspace_subscription_vat_version_id_vat_version_id_fk" FOREIGN KEY ("vat_version_id") REFERENCES "billing"."vat_version"("id") ON DELETE no action ON UPDATE no action;