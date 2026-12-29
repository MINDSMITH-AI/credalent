-- Custom migration (drizzle-kit generate --custom), AIV-P2-234 (#2073, ADR-029 point 10): the owner data step of
-- 0039_owner_backfill, repeated unchanged (the statement below is 0039's, character for character; a test compares
-- them). Every workspace's earliest active admin (created_at, then user id; a paused, invited or removed admin does not
-- count) becomes its owner, unless it already has an active owner.
-- Why again: 0039 left a workspace with an admin and no owner when the release-1 image created it while release 2
-- deployed (a deploy migrates first, then changes the image), when 0039 skipped it because its chosen admin was being
-- demoted or removed at that moment, or when release 2's image was rolled back and the older image created one. This
-- closes the `shortcut:` recorded in 0039, which stays as written (an applied migration is never edited).
-- MERGE CONDITION: this migration may only be merged once release 2 (66158a526, migration 0039 and its code, from
-- which a creator is the owner) is live in every environment that holds data (dev, and test and the pilot as they are
-- promoted). Merged earlier, 0039 and this would run in one deploy under the release-1 image, which goes on creating
-- workspaces with no owner until it is replaced, and the same gap would remain. It must merge before anything uses
-- `workspace.plan` (AIV-P5-080).
-- Expand only (ADR-004 point 3): no schema change, and the image before it already knows the role. Safe to run again.
-- Row-level security is forced for every role, so each workspace is changed under its own app.workspace_id, set
-- transaction-locally, with ids from the directory, the platform's list of workspaces (ADR-012 point 6).
-- The outer WHERE repeats "an active admin": after waiting for a role change or removal in flight, PostgreSQL re-checks
-- only the outer condition, not the subquery, so without it a person just demoted or removed would become the owner.
-- What no migration can fix: a workspace skipped here for that same reason (a change of its chosen admin in flight as
-- this runs) still has an admin and no owner, and so does one a rollback to the release-1 image creates after this.
-- Neither is repaired by hand: count them after each deploy (workspaces with an active admin and no active owner,
-- expected 0) and report the number. A workspace with no active admin is not a gap: its first admin to join becomes
-- the owner (acceptInvitation).
-- No audit entry is written: a module's migration never writes another module's tables (AGENTS.md 3.1), and this is a
-- data step of the platform, not a person's action. The change is recorded by this file and its release.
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
      ) AND "role" = 'admin' AND "status" = 'active' AND NOT EXISTS (
        SELECT 1 FROM "workspaces"."member"
          WHERE "workspace_id" = target AND "role" = 'owner' AND "status" = 'active'
      );
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END $$;
