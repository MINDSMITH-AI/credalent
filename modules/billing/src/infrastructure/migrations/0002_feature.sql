CREATE TABLE "billing"."feature" (
	"key" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"group" text NOT NULL,
	"type" text NOT NULL,
	"routes" text[] NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "feature_key_check" CHECK ("billing"."feature"."key" ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$'),
	CONSTRAINT "feature_label_check" CHECK (btrim("billing"."feature"."label") <> ''),
	CONSTRAINT "feature_routes_check" CHECK (cardinality("billing"."feature"."routes") > 0),
	CONSTRAINT "feature_group_check" CHECK ("billing"."feature"."group" in ('core', 'evidence', 'interviews', 'branding', 'security', 'platform')),
	CONSTRAINT "feature_type_check" CHECK ("billing"."feature"."type" in ('limit', 'monthly_quota', 'on_off', 'on_off_addon', 'addon'))
);
