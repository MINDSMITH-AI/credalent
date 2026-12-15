-- AIV-P1-316: a link belongs to a round (application and round number), one open at a time. Edited after generation:
-- the columns are added empty, filled from each link's interview and the surplus open links revoked per workspace
-- (row-level security stays on: each workspace is read under its own app.workspace_id, transaction-local), then the
-- the revocations use the database clock and write no audit entry (link revocation is never audited); the directory (no
-- tenant policy, as in workspaces 0008) lists every workspace; the columns are made required and the unique index is created.
ALTER TABLE "interviews"."candidate_links" ADD COLUMN "application_id" uuid;--> statement-breakpoint
ALTER TABLE "interviews"."candidate_links" ADD COLUMN "round" integer;--> statement-breakpoint
DO $$
DECLARE
  target uuid;
BEGIN
  -- Only where the workspaces schema exists: a database holding the interviews schema alone has no links to fill.
  IF to_regclass('workspaces.directory') IS NULL THEN RETURN; END IF;
  FOR target IN SELECT "workspace_id" FROM "workspaces"."directory" LOOP
    PERFORM set_config('app.workspace_id', target::text, true);
    UPDATE "interviews"."candidate_links" l
      SET "application_id" = i."application_id", "round" = i."round"
      FROM "interviews"."interview" i
      WHERE l."workspace_id" = target AND i."workspace_id" = l."workspace_id" AND i."id" = l."interview_id";
    -- Two open links for one round (a panel's rows each issued one): the newest stays open.
    UPDATE "interviews"."candidate_links" l
      SET "revoked_at" = now()
      WHERE l."workspace_id" = target AND l."revoked_at" IS NULL AND EXISTS (
        SELECT 1 FROM "interviews"."candidate_links" n
        WHERE n."workspace_id" = l."workspace_id" AND n."application_id" = l."application_id" AND n."round" = l."round"
          AND n."revoked_at" IS NULL AND (n."created_at", n."id") > (l."created_at", l."id"));
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END $$;--> statement-breakpoint
ALTER TABLE "interviews"."candidate_links" ALTER COLUMN "application_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "interviews"."candidate_links" ALTER COLUMN "round" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_links_one_open_per_round" ON "interviews"."candidate_links" USING btree ("workspace_id","application_id","round") WHERE "interviews"."candidate_links"."revoked_at" is null;
