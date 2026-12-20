-- Custom migration (drizzle-kit generate --custom), AIV-P2-163: Drizzle emits ENABLE but not FORCE row-level security
-- (ADR-005). An application's practical facts are edited in place: the app may insert and update them, never delete them;
-- they go with their application through the foreign key's ON DELETE CASCADE (erasure, the demo seed's reset).
ALTER TABLE "intake"."practical_facts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON "intake"."practical_facts" FROM aivera_app;
