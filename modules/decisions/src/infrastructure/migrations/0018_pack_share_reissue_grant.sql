-- Custom migration (drizzle-kit generate --custom), AIV-P1-477: "Issue a new link" replaces a live client link's token
-- hash, so the app may now change that column too; the link is still never deleted by the app.
GRANT UPDATE (token_hash) ON "decisions"."pack_share" TO aivera_app;
