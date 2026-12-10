-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "interviews"."live_task_prompt" FORCE ROW LEVEL SECURITY;
