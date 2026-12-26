-- Custom migration (drizzle-kit generate --custom): FORCE row-level security on the workspace-owned tables (ADR-005).
-- request_index is a platform table (ADR-028 point 3) and has no policy. The app's grants on the tables and the number
-- sequence are the migrator's default privileges (packages/db/src/migrate.ts).
ALTER TABLE "support"."request" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support"."message" FORCE ROW LEVEL SECURITY;
