CREATE TABLE "billing"."subscription_addon" (
	"subscription_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	CONSTRAINT "subscription_addon_subscription_id_feature_key_pk" PRIMARY KEY("subscription_id","feature_key")
);
--> statement-breakpoint
CREATE TABLE "billing"."subscription_override" (
	"subscription_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	"kind" text NOT NULL,
	"number_value" integer,
	"ends_on" date NOT NULL,
	CONSTRAINT "subscription_override_subscription_id_feature_key_pk" PRIMARY KEY("subscription_id","feature_key"),
	CONSTRAINT "subscription_override_kind_check" CHECK ("billing"."subscription_override"."kind" in ('number', 'off', 'on')),
	CONSTRAINT "subscription_override_value_check" CHECK (("billing"."subscription_override"."kind" = 'number') = ("billing"."subscription_override"."number_value" is not null) and coalesce("billing"."subscription_override"."number_value", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "billing"."subscription_addon" ADD CONSTRAINT "subscription_addon_subscription_id_workspace_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "billing"."workspace_subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscription_addon" ADD CONSTRAINT "subscription_addon_feature_key_feature_key_fk" FOREIGN KEY ("feature_key") REFERENCES "billing"."feature"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscription_override" ADD CONSTRAINT "subscription_override_subscription_id_workspace_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "billing"."workspace_subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscription_override" ADD CONSTRAINT "subscription_override_feature_key_feature_key_fk" FOREIGN KEY ("feature_key") REFERENCES "billing"."feature"("key") ON DELETE no action ON UPDATE no action;