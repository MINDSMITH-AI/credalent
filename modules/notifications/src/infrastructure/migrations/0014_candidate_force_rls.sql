-- Custom migration (drizzle-kit generate --custom): FORCE row-level security on the candidate's own tables (ADR-009)
-- and on the workspace's mirror of their choices (ADR-005). candidate_inbox is a platform table of account ids only and
-- has no policy. The app's grants are the migrator's default privileges (packages/db/src/migrate.ts).
ALTER TABLE "notifications"."candidate_choice" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_notification" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications"."candidate_mute" FORCE ROW LEVEL SECURITY;
