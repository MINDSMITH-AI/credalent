-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "billing"."inbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing"."usage_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing"."usage_meter" FORCE ROW LEVEL SECURITY;
