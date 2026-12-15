# outbox-relay
Relays rows from a PostgreSQL outbox table to a queue. At-least-once: consumers must be idempotent on the event id. No ordering across aggregates.
