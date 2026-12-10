CREATE TABLE "assessment"."calibration" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"candidate_ids" uuid[] NOT NULL,
	"started_by" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calibration_candidates_check" CHECK (cardinality("assessment"."calibration"."candidate_ids") between 1 and 6)
);
--> statement-breakpoint
ALTER TABLE "assessment"."calibration" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment"."calibration_view" (
	"workspace_id" uuid NOT NULL,
	"calibration_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"view" text NOT NULL,
	"reason" text,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calibration_view_calibration_id_candidate_id_user_id_pk" PRIMARY KEY("calibration_id","candidate_id","user_id"),
	CONSTRAINT "calibration_view_view_check" CHECK ("assessment"."calibration_view"."view" in ('agree', 'higher', 'lower')),
	CONSTRAINT "calibration_view_reason_check" CHECK (("assessment"."calibration_view"."view" = 'agree' and "assessment"."calibration_view"."reason" is null) or ("assessment"."calibration_view"."view" <> 'agree' and coalesce(btrim("assessment"."calibration_view"."reason"), '') <> '' and char_length("assessment"."calibration_view"."reason") <= 2000))
);
--> statement-breakpoint
ALTER TABLE "assessment"."calibration_view" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessment"."calibration_view" ADD CONSTRAINT "calibration_view_calibration_id_calibration_id_fk" FOREIGN KEY ("calibration_id") REFERENCES "assessment"."calibration"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calibration_job_version_idx" ON "assessment"."calibration" USING btree ("workspace_id","job_id","rubric_version_id");--> statement-breakpoint
CREATE POLICY "calibration_tenant_isolation" ON "assessment"."calibration" AS PERMISSIVE FOR ALL TO public USING ("assessment"."calibration"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("assessment"."calibration"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "calibration_view_tenant_isolation" ON "assessment"."calibration_view" AS PERMISSIVE FOR ALL TO public USING ("assessment"."calibration_view"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("assessment"."calibration_view"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);