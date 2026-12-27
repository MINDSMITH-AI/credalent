-- AIV-P2-206 (ADR-029 point 10): the `owner` role with one active owner per workspace, and the hand-over request.
-- Edited after generation: FORCE row-level security on the new table (Drizzle emits ENABLE only, ADR-005).
-- Expand only (ADR-004 point 3): nothing here makes anyone an owner, so the previous image runs on it unchanged. The
-- data step that gives each workspace its owner is a later release's migration, once this code is live.
CREATE TABLE "workspaces"."hand_over" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"status" text NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "hand_over_status_check" CHECK ("workspaces"."hand_over"."status" in ('asked', 'accepted', 'ended')),
	CONSTRAINT "hand_over_accepted_check" CHECK (("workspaces"."hand_over"."status" = 'accepted') = ("workspaces"."hand_over"."accepted_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."hand_over" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."member" DROP CONSTRAINT "member_role_check";--> statement-breakpoint
ALTER TABLE "workspaces"."hand_over" ADD CONSTRAINT "hand_over_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "member_one_owner" ON "workspaces"."member" USING btree ("workspace_id") WHERE "workspaces"."member"."role" = 'owner' and "workspaces"."member"."status" = 'active';--> statement-breakpoint
ALTER TABLE "workspaces"."member" ADD CONSTRAINT "member_role_check" CHECK ("workspaces"."member"."role" in ('owner', 'admin', 'recruiter', 'hiring_owner', 'interviewer'));--> statement-breakpoint
CREATE POLICY "hand_over_tenant_isolation" ON "workspaces"."hand_over" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."hand_over"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."hand_over"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."hand_over" FORCE ROW LEVEL SECURITY;
