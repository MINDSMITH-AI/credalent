-- Custom migration (drizzle-kit generate --custom), AIV-P2-167: Drizzle emits ENABLE but not FORCE row-level security
-- (ADR-005).
ALTER TABLE "intake"."channel_switches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "intake"."channel_arrivals" FORCE ROW LEVEL SECURITY;
