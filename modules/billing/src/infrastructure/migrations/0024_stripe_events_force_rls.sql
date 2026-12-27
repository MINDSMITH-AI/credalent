-- Custom migration (drizzle-kit generate --custom) for AIV-P4-005: Drizzle emits ENABLE but not FORCE row-level security
-- (ADR-005, ADR-009). An applied Stripe event is never changed or removed by the app.
ALTER TABLE "billing"."stripe_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "billing"."stripe_events" FROM aivera_app;--> statement-breakpoint
-- The grants accountOutboxTable documents (packages/db/src/outbox.ts): the relay reads every event and changes only the
-- delivery columns, with no grant on any other table.
ALTER TABLE "billing"."outbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "billing"."outbox" FROM aivera_app;--> statement-breakpoint
GRANT USAGE ON SCHEMA "billing" TO aivera_relay;--> statement-breakpoint
GRANT SELECT (id, workspace_id, type, payload, correlation_id, dedupe_key, occurred_at, attempts, next_attempt_at, sent_at),
  UPDATE (attempts, next_attempt_at, sent_at) ON "billing"."outbox" TO aivera_relay;
