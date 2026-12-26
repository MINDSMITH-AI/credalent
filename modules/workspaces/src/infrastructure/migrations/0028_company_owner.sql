-- AIV-P2-206 (ADR-029 point 10): the `owner` role with one active owner per workspace, and the hand-over request.
-- Edited after generation: FORCE row-level security on the new table (Drizzle emits ENABLE only, ADR-005), and the
-- data step at the end.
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
ALTER TABLE "workspaces"."hand_over" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Every existing workspace's earliest active admin (created_at, then user id) becomes its owner; a workspace with no
-- active admin gets none, and its first admin to join becomes the owner (acceptInvitation). Row-level security is
-- forced for every role, so each workspace is changed under its own app.workspace_id, set transaction-locally, with
-- ids from the directory, the platform's list of workspaces (ADR-012 point 6).
DO $$
DECLARE
  target uuid;
BEGIN
  FOR target IN SELECT "workspace_id" FROM "workspaces"."directory" LOOP
    PERFORM set_config('app.workspace_id', target::text, true);
    UPDATE "workspaces"."member" SET "role" = 'owner'
      WHERE "workspace_id" = target AND "user_id" = (
        SELECT "user_id" FROM "workspaces"."member"
          WHERE "workspace_id" = target AND "role" = 'admin' AND "status" = 'active'
          ORDER BY "created_at", "user_id" LIMIT 1
      );
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END $$;
