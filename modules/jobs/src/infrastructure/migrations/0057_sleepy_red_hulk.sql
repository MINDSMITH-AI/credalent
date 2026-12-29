-- AIV-P5-062: an operator's decision on a listing with its owner's one appeal, and the listing's open-appeal marker.
-- One workspace-owned table; FORCE ROW LEVEL SECURITY is appended below, as 0045 does (Drizzle emits ENABLE only).
CREATE TABLE "jobs"."listing_decision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"decided_by" uuid NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"hidden_before" boolean NOT NULL,
	"appealed_by" uuid,
	"appealed_at" timestamp with time zone,
	"explanation" text,
	"outcome" text,
	"outcome_reason" text,
	"outcome_by" uuid,
	"outcome_at" timestamp with time zone,
	CONSTRAINT "listing_decision_check" CHECK ("jobs"."listing_decision"."decision" in ('fix_asked', 'removed')),
	CONSTRAINT "listing_decision_outcome_check" CHECK ("jobs"."listing_decision"."outcome" in ('accepted', 'kept')),
	CONSTRAINT "listing_decision_appeal_check" CHECK (num_nulls("jobs"."listing_decision"."appealed_by", "jobs"."listing_decision"."appealed_at", "jobs"."listing_decision"."explanation") in (0, 3)),
	CONSTRAINT "listing_decision_outcome_whole_check" CHECK (num_nulls("jobs"."listing_decision"."outcome", "jobs"."listing_decision"."outcome_reason", "jobs"."listing_decision"."outcome_by", "jobs"."listing_decision"."outcome_at") in (0, 4) and ("jobs"."listing_decision"."outcome" is null or "jobs"."listing_decision"."appealed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "jobs"."listing_decision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."public_job" ADD COLUMN "appealed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs"."listing_decision" ADD CONSTRAINT "listing_decision_job_fk" FOREIGN KEY ("workspace_id","job_id") REFERENCES "jobs"."job"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_decision_job_idx" ON "jobs"."listing_decision" USING btree ("workspace_id","job_id","decided_at");--> statement-breakpoint
CREATE POLICY "listing_decision_tenant_isolation" ON "jobs"."listing_decision" AS PERMISSIVE FOR ALL TO public USING ("jobs"."listing_decision"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."listing_decision"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "listing_decision_job_scope" ON "jobs"."listing_decision" AS RESTRICTIVE FOR ALL TO public USING (exists (select 1 from "jobs"."job" where "jobs"."job"."id" = "jobs"."listing_decision"."job_id")) WITH CHECK (exists (select 1 from "jobs"."job" where "jobs"."job"."id" = "jobs"."listing_decision"."job_id"));--> statement-breakpoint
ALTER TABLE "jobs"."listing_decision" FORCE ROW LEVEL SECURITY;
