-- Custom migration (drizzle-kit generate --custom), AIV-P2-206, release 2 (ADR-029 point 10): every workspace's earliest
-- active admin (created_at, then user id) becomes its owner. Runs only once release 1 is live, whose image already
-- understands the role (ADR-004 point 3). A workspace that already has an active owner is left as it is, so this is
-- safe to run again; one with no active admin gets none, and its first admin to join becomes the owner
-- (acceptInvitation). Row-level security is forced for every role, so each workspace is changed under its own
-- app.workspace_id, set transaction-locally, with ids from the directory, the platform's list of workspaces (ADR-012
-- point 6).
-- MERGE CONDITION: this migration may only be merged once release 1 (migration 0028 and its code) is live in every
-- environment that holds data (dev, and test and the pilot when they are next promoted). Otherwise 0028 and this run
-- together there under an image from before the owner role, which cannot authorise an owner.
-- The outer WHERE repeats "an active admin": if a role change or removal of that member is in flight, the update waits
-- for it and PostgreSQL then re-checks only the outer condition, not the subquery, so without it a person just demoted
-- or removed would become the owner. With it that workspace is skipped and stays without an owner, which is safe.
-- shortcut: a workspace is left with an admin and no owner when this skips it, when the release-1 image creates it
-- while release 2 deploys, or after a rollback of release 2's image. It keeps its admin and the last-admin rule
-- meanwhile, so nothing breaks; upgrade by repeating this data step in a later migration (AIV-P2-234, #2073) before
-- anything uses `workspace.plan`, which a workspace without an owner could not open.
-- No audit entry is written: a module's migration never writes another module's tables (AGENTS.md 3.1). The change is
-- recorded by this file and its release; a workspace's own log shows its first admin as the owner from this release
-- on, with no entry of the change.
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
