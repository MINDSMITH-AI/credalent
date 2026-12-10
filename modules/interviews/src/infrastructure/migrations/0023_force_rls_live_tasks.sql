-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "interviews"."live_task_library" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."live_task_attempt" FORCE ROW LEVEL SECURITY;
