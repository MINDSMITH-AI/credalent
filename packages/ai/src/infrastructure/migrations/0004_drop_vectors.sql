-- Custom migration (drizzle-kit generate --custom): evidence search no longer uses vectors (AIV-P1-794). The table stays,
-- empty, for the release before this one: it may still run (the old worker until it stops, or a rollback), so its inserts
-- are dropped, never refused, and its reads and deletes find nothing.
CREATE RULE "chunk_keeps_nothing" AS ON INSERT TO "search"."chunk" DO INSTEAD NOTHING;--> statement-breakpoint
TRUNCATE "search"."chunk";
