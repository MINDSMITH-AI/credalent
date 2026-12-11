-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-009).
ALTER TABLE "billing"."subscription" FORCE ROW LEVEL SECURITY;
