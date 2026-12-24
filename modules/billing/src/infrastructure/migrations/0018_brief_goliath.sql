CREATE TABLE "billing"."inbox" (
	"consumer" text NOT NULL,
	"message_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"handled_at" timestamp with time zone NOT NULL,
	CONSTRAINT "inbox_consumer_message_id_pk" PRIMARY KEY("consumer","message_id")
);
--> statement-breakpoint
ALTER TABLE "billing"."inbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."usage_item" (
	"workspace_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	"item_id" uuid NOT NULL,
	"month" text NOT NULL,
	"counted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_item_workspace_id_feature_key_item_id_pk" PRIMARY KEY("workspace_id","feature_key","item_id")
);
--> statement-breakpoint
ALTER TABLE "billing"."usage_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."usage_meter" (
	"workspace_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	"month" text NOT NULL,
	"used" integer NOT NULL,
	"overage_units" integer NOT NULL,
	"overage_amount_minor" integer NOT NULL,
	"overage_currency" text DEFAULT 'AED' NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_meter_workspace_id_feature_key_month_pk" PRIMARY KEY("workspace_id","feature_key","month"),
	CONSTRAINT "usage_meter_month_check" CHECK ("billing"."usage_meter"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "usage_meter_counts_check" CHECK ("billing"."usage_meter"."used" >= 0 and "billing"."usage_meter"."overage_units" between 0 and "billing"."usage_meter"."used" and "billing"."usage_meter"."overage_amount_minor" >= 0),
	CONSTRAINT "usage_meter_currency_check" CHECK ("billing"."usage_meter"."overage_currency" = 'AED')
);
--> statement-breakpoint
ALTER TABLE "billing"."usage_meter" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "inbox_tenant_isolation" ON "billing"."inbox" AS PERMISSIVE FOR ALL TO public USING ("billing"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "usage_item_tenant_isolation" ON "billing"."usage_item" AS PERMISSIVE FOR ALL TO public USING ("billing"."usage_item"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."usage_item"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "usage_meter_tenant_isolation" ON "billing"."usage_meter" AS PERMISSIVE FOR ALL TO public USING ("billing"."usage_meter"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."usage_meter"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);