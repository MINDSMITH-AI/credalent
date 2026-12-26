-- Custom migration (drizzle-kit generate --custom): FORCE row-level security on the candidate's own tables (ADR-009).
ALTER TABLE "support"."candidate_request" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support"."candidate_message" FORCE ROW LEVEL SECURITY;
