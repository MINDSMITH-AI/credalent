CREATE TABLE "billing"."plan_feature" (
	"plan_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	"kind" text NOT NULL,
	"number_value" integer,
	"addon_price_amount_minor" integer,
	"addon_currency" text,
	CONSTRAINT "plan_feature_plan_id_feature_key_pk" PRIMARY KEY("plan_id","feature_key"),
	CONSTRAINT "plan_feature_kind_check" CHECK ("billing"."plan_feature"."kind" in ('number', 'off', 'on', 'addon')),
	CONSTRAINT "plan_feature_value_check" CHECK (("billing"."plan_feature"."kind" = 'number') = ("billing"."plan_feature"."number_value" is not null) and coalesce("billing"."plan_feature"."number_value", 0) >= 0),
	CONSTRAINT "plan_feature_addon_check" CHECK (("billing"."plan_feature"."kind" = 'addon') = ("billing"."plan_feature"."addon_price_amount_minor" is not null) and ("billing"."plan_feature"."kind" = 'addon') = ("billing"."plan_feature"."addon_currency" is not null) and coalesce("billing"."plan_feature"."addon_price_amount_minor", 0) >= 0 and coalesce("billing"."plan_feature"."addon_currency", 'AED') = 'AED')
);
--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD CONSTRAINT "plan_feature_plan_id_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "billing"."plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD CONSTRAINT "plan_feature_feature_key_feature_key_fk" FOREIGN KEY ("feature_key") REFERENCES "billing"."feature"("key") ON DELETE no action ON UPDATE no action;