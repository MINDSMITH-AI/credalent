-- Custom migration (drizzle-kit generate --custom), AIV-P2-176: the automatic intake routes and the monthly CVs read
-- (owner, 23 Dec 2026). Uploads and the public job page are never gated, and the inbound API reuses `api.access`.
-- ON CONFLICT keeps what an operator already changed. No plan gets a value here: a saved plan is never changed.
INSERT INTO "billing"."feature" ("key", "label", "group", "type", "routes", "position", "created_at", "updated_at") VALUES
  ('intake.email', 'Email address per job', 'intake', 'on_off', ARRAY['/jobs/:id/import', 'POST /api/inbound-email'], 14, now(), now()),
  ('intake.outlook', 'Outlook folder', 'intake', 'on_off', ARRAY['/settings/integrations', '/jobs/:id/import', 'Outlook folder import (worker)'], 15, now(), now()),
  ('intake.cvs', 'CVs read', 'intake', 'monthly_quota', ARRAY['/jobs/:id/import', 'POST /api/inbound-email', 'POST /api/v1/jobs/:jobId/applications'], 16, now(), now())
ON CONFLICT ("key") DO NOTHING;
