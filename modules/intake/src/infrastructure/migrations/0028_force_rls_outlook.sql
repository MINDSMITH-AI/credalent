-- Custom migration (drizzle-kit generate --custom), AIV-P2-173: Drizzle emits ENABLE but not FORCE row-level security
-- (ADR-005).
ALTER TABLE "intake"."outlook_connections" FORCE ROW LEVEL SECURITY;
