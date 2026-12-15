CREATE TABLE "audit"."note" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit"."note" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit"."entry" DROP CONSTRAINT "entry_note_check";--> statement-breakpoint
ALTER TABLE "audit"."entry" ADD COLUMN "note_id" uuid;--> statement-breakpoint
CREATE INDEX "note_person_idx" ON "audit"."note" USING btree ("workspace_id","person_id");--> statement-breakpoint
ALTER TABLE "audit"."entry" ADD CONSTRAINT "entry_note_check" CHECK ("audit"."entry"."action" not in ('score.changed', 'decision.recorded', 'ai_budget.changed', 'evidence.contradiction_resolved', 'evidence.level_changed', 'application.stage_changed', 'job.closed', 'job.reopened', 'hire.recorded', 'workspace.connector_enabled', 'workspace.connector_disabled', 'rubric.approved') or coalesce(btrim("audit"."entry"."note"), '') <> '' or "audit"."entry"."note_id" is not null) NOT VALID;--> statement-breakpoint
CREATE POLICY "note_tenant_isolation" ON "audit"."note" AS PERMISSIVE FOR ALL TO public USING ("audit"."note"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("audit"."note"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- By hand (ADR-025): FORCE row-level security (ADR-005); a note is inserted, read and deleted on erasure, never changed.
ALTER TABLE "audit"."note" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, TRUNCATE ON "audit"."note" FROM aivera_app;
