-- Custom migration (drizzle-kit generate --custom): the relay parks a row it stops sending (AIV-P1-425).
GRANT SELECT (parked_reason), UPDATE (parked_reason) ON "candidate_accounts"."outbox" TO aivera_relay;
