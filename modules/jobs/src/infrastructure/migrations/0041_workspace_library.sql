-- AIV-P1-559: the workspace library. Expand only (ADR-004 point 3): three new workspace-owned tables and one nullable
-- column. Each table has the tenant policy on app.workspace_id and, as Drizzle emits ENABLE only, FORCE ROW LEVEL SECURITY
-- below (ADR-005). The platform catalogue tables are not touched.
CREATE TABLE "jobs"."library_definition" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"mode" text NOT NULL,
	"pack_key" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"description" text,
	"level_1" text,
	"level_2" text,
	"level_3" text,
	"level_4" text,
	"level_5" text,
	"indicators" text[],
	"negative_indicators" text[],
	"aliases" text[],
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "library_definition_ref_key" UNIQUE("workspace_id","kind","pack_key","key"),
	CONSTRAINT "library_definition_kind_check" CHECK ("jobs"."library_definition"."kind" in ('competency', 'skill')),
	CONSTRAINT "library_definition_mode_check" CHECK ("jobs"."library_definition"."mode" in ('extends', 'overrides', 'new')),
	CONSTRAINT "library_definition_text_check" CHECK (btrim("jobs"."library_definition"."key") <> '' and btrim("jobs"."library_definition"."name") <> ''),
	CONSTRAINT "library_definition_new_check" CHECK ("jobs"."library_definition"."mode" <> 'new' or ("jobs"."library_definition"."key" ~ '^[a-z][a-z0-9_]{2,47}$' and "jobs"."library_definition"."key" not in ('none', 'several', 'other') and "jobs"."library_definition"."pack_key" = '' and btrim("jobs"."library_definition"."description") <> '' and "jobs"."library_definition"."level_1" is not null and "jobs"."library_definition"."level_2" is not null and "jobs"."library_definition"."level_3" is not null and "jobs"."library_definition"."level_4" is not null and "jobs"."library_definition"."level_5" is not null)),
	CONSTRAINT "library_definition_category_check" CHECK (("jobs"."library_definition"."kind" = 'skill' and "jobs"."library_definition"."mode" = 'new') = ("jobs"."library_definition"."category" is not null)),
	CONSTRAINT "library_definition_lists_check" CHECK (("jobs"."library_definition"."kind" = 'skill' and "jobs"."library_definition"."indicators" is null and "jobs"."library_definition"."negative_indicators" is null) or ("jobs"."library_definition"."kind" = 'competency' and "jobs"."library_definition"."aliases" is null))
);
--> statement-breakpoint
ALTER TABLE "jobs"."library_definition" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "jobs"."role_template" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"seniority_track" text,
	"seniority_level" text,
	"competencies" jsonb NOT NULL,
	"skills" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "role_template_name_key" UNIQUE("workspace_id","name"),
	CONSTRAINT "role_template_name_check" CHECK (btrim("jobs"."role_template"."name") <> ''),
	CONSTRAINT "role_template_seniority_check" CHECK (coalesce(("jobs"."role_template"."seniority_track" is null and "jobs"."role_template"."seniority_level" is null) or ("jobs"."role_template"."seniority_track" = 'individual' and "jobs"."role_template"."seniority_level" in ('entry', 'junior', 'mid', 'senior', 'staff', 'principal')) or ("jobs"."role_template"."seniority_track" = 'management' and "jobs"."role_template"."seniority_level" in ('lead', 'manager', 'senior_manager', 'director')), false)),
	CONSTRAINT "role_template_lists_check" CHECK (jsonb_typeof("jobs"."role_template"."competencies") = 'array' and jsonb_typeof("jobs"."role_template"."skills") = 'array')
);
--> statement-breakpoint
ALTER TABLE "jobs"."role_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "jobs"."workspace_library" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"ask_by_default" text[] DEFAULT '{}'::text[] NOT NULL,
	"never_ask" text[] NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "workspace_library_revision_check" CHECK ("jobs"."workspace_library"."revision" >= 1),
	CONSTRAINT "workspace_library_ask_check" CHECK ("jobs"."workspace_library"."ask_by_default" <@ array['cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note']),
	CONSTRAINT "workspace_library_never_check" CHECK ("jobs"."workspace_library"."never_ask" @> array['proprietary_code', 'confidential_material'] and "jobs"."workspace_library"."never_ask" <@ array['cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note', 'proprietary_code', 'confidential_material'] and not ("jobs"."workspace_library"."ask_by_default" && "jobs"."workspace_library"."never_ask"))
);
--> statement-breakpoint
ALTER TABLE "jobs"."workspace_library" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."job" ADD COLUMN "library_revision" integer;--> statement-breakpoint
CREATE INDEX "library_definition_workspace_idx" ON "jobs"."library_definition" USING btree ("workspace_id","kind");--> statement-breakpoint
CREATE POLICY "library_definition_tenant_isolation" ON "jobs"."library_definition" AS PERMISSIVE FOR ALL TO public USING ("jobs"."library_definition"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."library_definition"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "role_template_tenant_isolation" ON "jobs"."role_template" AS PERMISSIVE FOR ALL TO public USING ("jobs"."role_template"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."role_template"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "workspace_library_tenant_isolation" ON "jobs"."workspace_library" AS PERMISSIVE FOR ALL TO public USING ("jobs"."workspace_library"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("jobs"."workspace_library"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "jobs"."library_definition" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."role_template" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs"."workspace_library" FORCE ROW LEVEL SECURITY;
