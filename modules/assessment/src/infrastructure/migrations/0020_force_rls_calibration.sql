-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "assessment"."calibration" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "assessment"."calibration_view" FORCE ROW LEVEL SECURITY;
