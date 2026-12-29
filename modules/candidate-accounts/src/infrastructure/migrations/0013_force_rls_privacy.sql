-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-009).
ALTER TABLE "candidate_accounts"."data_request" FORCE ROW LEVEL SECURITY;
