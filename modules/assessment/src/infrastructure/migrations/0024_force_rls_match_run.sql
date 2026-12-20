-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "assessment"."match_run" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "assessment"."match_check" FORCE ROW LEVEL SECURITY;
