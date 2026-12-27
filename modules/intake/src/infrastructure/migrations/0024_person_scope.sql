-- AIV-P2-219 (ADR-029 point 11): a recruiter in a group (app.person_scope = 'jobs') reaches an application only through
-- a job they see, and a person only through such an application.
-- Edited after generation: the policy on candidates.person is written here, not in the candidates module's migrations,
-- because it reads intake.application, which that module's earlier migrations run before (packages/db/src/modules.ts).
-- A merged record follows the record it was merged into, one step. A person's identifiers follow the person, and a
-- team note follows its job; they are written here for the same reason.
-- Expand only (ADR-004 point 3): with app.person_scope unset, as the previous image and every worker leave it, both
-- policies narrow nothing.
CREATE POLICY "application_job_scope" ON "intake"."application" AS RESTRICTIVE FOR ALL TO public USING ((nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from jobs.job j where j.workspace_id = "intake"."application"."workspace_id" and j.id = "intake"."application"."job_id"))) WITH CHECK ((nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from jobs.job j where j.workspace_id = "intake"."application"."workspace_id" and j.id = "intake"."application"."job_id")));--> statement-breakpoint
CREATE POLICY "person_job_scope" ON "candidates"."person" AS RESTRICTIVE FOR SELECT TO public USING ((nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from intake.application a where a.workspace_id = "candidates"."person"."workspace_id" and a.person_id in ("candidates"."person"."id", "candidates"."person"."merged_into_id"))));
--> statement-breakpoint
CREATE POLICY "person_identifier_job_scope" ON "candidates"."person_identifier" AS RESTRICTIVE FOR SELECT TO public USING ((nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from candidates.person p where p.workspace_id = "candidates"."person_identifier"."workspace_id" and p.id = "candidates"."person_identifier"."person_id")));
--> statement-breakpoint
CREATE POLICY "note_job_scope" ON "candidates"."note" AS RESTRICTIVE FOR SELECT TO public USING ((nullif(current_setting('app.person_scope', true), '') is null or exists (select 1 from jobs.job j where j.workspace_id = "candidates"."note"."workspace_id" and j.id = "candidates"."note"."job_id")));
