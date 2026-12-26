-- Custom migration (drizzle-kit generate --custom): FORCE row-level security on the candidate's own tables (ADR-009) and
-- on the followers of a known problem (ADR-005).
ALTER TABLE "support"."candidate_request" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support"."candidate_message" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support"."problem_follower" FORCE ROW LEVEL SECURITY;
