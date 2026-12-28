-- Custom migration (drizzle-kit generate --custom), AIV-P1-425: the relay parks a row it stops sending; the app
-- requeues a parked row and prunes long-sent ones, each limited by the table's restrictive policies.
GRANT UPDATE (parked_reason) ON "notifications"."outbox" TO aivera_relay;--> statement-breakpoint
GRANT UPDATE (attempts, next_attempt_at, parked_reason), DELETE ON "notifications"."outbox" TO aivera_app;
