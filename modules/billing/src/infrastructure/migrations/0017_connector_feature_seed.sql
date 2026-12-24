-- Custom migration (drizzle-kit generate --custom), AIV-P5-070: the ChatGPT and Claude connector has its own switch,
-- never `api.access` (ADR-023 point 13). ON CONFLICT keeps what an operator already changed. No plan gets a value here:
-- a saved plan is never changed, so it reads Off until one is made with it (ADR-023 point 10).
INSERT INTO "billing"."feature" ("key", "label", "group", "type", "routes", "position", "created_at", "updated_at") VALUES
  ('api.connector', 'ChatGPT and Claude connector', 'platform', 'on_off', ARRAY['/api/mcp', '/settings/integrations'], 17, now(), now())
ON CONFLICT ("key") DO NOTHING;
