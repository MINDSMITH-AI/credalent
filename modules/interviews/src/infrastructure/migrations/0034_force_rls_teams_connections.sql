-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "interviews"."teams_connections" FORCE ROW LEVEL SECURITY;
