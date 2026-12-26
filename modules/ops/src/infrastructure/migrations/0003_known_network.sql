CREATE TABLE "ops"."business_month" (
	"month" text PRIMARY KEY NOT NULL,
	"costs" jsonb,
	"bank_minor" bigint,
	"spend" jsonb,
	"goals" jsonb,
	"example" boolean DEFAULT false NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "business_month_check" CHECK ("ops"."business_month"."month" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "ops"."company_source" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "company_source_check" CHECK ("ops"."company_source"."source" in ('recruiter_share', 'search', 'linkedin', 'customer', 'partner', 'other'))
);
--> statement-breakpoint
CREATE TABLE "ops"."visit_day" (
	"day" date NOT NULL,
	"audience" text NOT NULL,
	"source" text NOT NULL,
	"example" boolean DEFAULT false NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	"sign_ups" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "visit_day_day_audience_source_example_pk" PRIMARY KEY("day","audience","source","example"),
	CONSTRAINT "visit_day_audience_check" CHECK ("ops"."visit_day"."audience" in ('company', 'candidate')),
	CONSTRAINT "visit_day_source_check" CHECK ("ops"."visit_day"."source" in ('recruiter_share', 'search', 'linkedin', 'customer', 'partner', 'other')),
	CONSTRAINT "visit_day_counts_check" CHECK ("ops"."visit_day"."visits" >= 0 and "ops"."visit_day"."sign_ups" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ops"."platform_setting" ADD COLUMN "decision_on" date;