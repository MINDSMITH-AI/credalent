CREATE TABLE "intake"."practical_facts" (
	"workspace_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"salary_min_minor" integer,
	"salary_max_minor" integer,
	"salary_currency" text,
	"salary_negotiable" boolean,
	"notice_days" integer,
	"right_to_work" text,
	"location" text,
	"can_work_from_job_location" boolean,
	"shifts" text[] DEFAULT '{}'::text[] NOT NULL,
	"sources" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "practical_facts_pkey" PRIMARY KEY("workspace_id","application_id"),
	CONSTRAINT "practical_facts_notice_check" CHECK ("intake"."practical_facts"."notice_days" between 0 and 180),
	CONSTRAINT "practical_facts_salary_check" CHECK (num_nonnulls("intake"."practical_facts"."salary_min_minor", "intake"."practical_facts"."salary_max_minor", "intake"."practical_facts"."salary_currency") in (0, 3) and ("intake"."practical_facts"."salary_min_minor" is null or ("intake"."practical_facts"."salary_min_minor" > 0 and "intake"."practical_facts"."salary_min_minor" <= "intake"."practical_facts"."salary_max_minor" and "intake"."practical_facts"."salary_currency" in ('AED', 'SAR')))),
	CONSTRAINT "practical_facts_right_to_work_check" CHECK ("intake"."practical_facts"."right_to_work" in ('yes', 'needs_sponsorship')),
	CONSTRAINT "practical_facts_location_check" CHECK ("intake"."practical_facts"."location" = btrim("intake"."practical_facts"."location") and "intake"."practical_facts"."location" <> '' and char_length("intake"."practical_facts"."location") <= 80),
	CONSTRAINT "practical_facts_shifts_check" CHECK ("intake"."practical_facts"."shifts" <@ array['day', 'evening', 'night', 'weekend']::text[] and cardinality("intake"."practical_facts"."shifts") <= 4 and array_position("intake"."practical_facts"."shifts", null) is null),
	CONSTRAINT "practical_facts_sources_check" CHECK (jsonb_typeof("intake"."practical_facts"."sources") = 'object')
);
--> statement-breakpoint
ALTER TABLE "intake"."practical_facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "intake"."practical_facts" ADD CONSTRAINT "practical_facts_application_fk" FOREIGN KEY ("workspace_id","application_id") REFERENCES "intake"."application"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "practical_facts_tenant_isolation" ON "intake"."practical_facts" AS PERMISSIVE FOR ALL TO public USING ("intake"."practical_facts"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."practical_facts"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);