-- AIV-P2-205 (ADR-029 points 6 and 10): the change of owner two operators agreed to, waiting for the owner's 3 days.
-- Edited after generation: FORCE row-level security on the new table (Drizzle emits ENABLE only, ADR-005).
-- Expand only (ADR-004 point 3): a new table the previous image never reads, so it runs on this schema unchanged.
CREATE TABLE "workspaces"."owner_change" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"asked_by" uuid NOT NULL,
	"agreed_by" uuid NOT NULL,
	"apply_at" timestamp with time zone NOT NULL,
	CONSTRAINT "owner_change_two_people_check" CHECK ("workspaces"."owner_change"."asked_by" <> "workspaces"."owner_change"."agreed_by")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."owner_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."owner_change" ADD CONSTRAINT "owner_change_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "owner_change_tenant_isolation" ON "workspaces"."owner_change" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."owner_change"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."owner_change"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."owner_change" FORCE ROW LEVEL SECURITY;
