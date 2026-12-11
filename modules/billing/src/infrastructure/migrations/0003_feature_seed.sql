-- Custom migration (drizzle-kit generate --custom), AIV-P5-039: the feature master as artboard 5.1 draws it (13
-- features in 6 groups, UAE only). ON CONFLICT keeps what an operator already changed, so a re-run never overwrites it.
INSERT INTO "billing"."feature" ("key", "label", "group", "type", "routes", "position", "created_at", "updated_at") VALUES
  ('core.members', 'Members', 'core', 'limit', ARRAY['/settings/people'], 1, now(), now()),
  ('core.jobs', 'Live jobs', 'core', 'limit', ARRAY['/jobs', '/jobs/new'], 2, now(), now()),
  ('evidence.checks', 'Evidence checks', 'evidence', 'monthly_quota', ARRAY['/jobs/:id/evidence', 'POST /api/evidence/check'], 3, now(), now()),
  ('evidence.authorship', 'Authorship checks', 'evidence', 'on_off', ARRAY['/jobs/:id/evidence'], 4, now(), now()),
  ('interviews.calendar', 'Calendar sync', 'interviews', 'on_off', ARRAY['/interviews?view=calendar'], 5, now(), now()),
  ('interviews.live', 'Live interview assistant', 'interviews', 'on_off_addon', ARRAY['/interviews/:id/live'], 6, now(), now()),
  ('lang.arabic', 'Arabic interview guides', 'interviews', 'addon', ARRAY['/interviews/:id/guide?lang=ar'], 7, now(), now()),
  ('brand.workspace', 'Your logo and colours', 'branding', 'on_off', ARRAY['/settings/brand', 'All workspace emails'], 8, now(), now()),
  ('packs.client', 'Client shortlist page', 'branding', 'on_off', ARRAY['/packs/:id/send', '/share/:token', 'POST /api/packs/:id/share'], 9, now(), now()),
  ('brand.domain', 'Custom domain', 'branding', 'on_off', ARRAY['/settings/domain'], 10, now(), now()),
  ('auth.sso', 'Microsoft single sign-on', 'security', 'on_off', ARRAY['/settings/security', '/sign-in'], 11, now(), now()),
  ('export.audit', 'Audit trail export', 'security', 'on_off', ARRAY['/jobs/:id/export'], 12, now(), now()),
  ('api.access', 'API access', 'platform', 'on_off', ARRAY['/settings/api', '/api/*'], 13, now(), now())
ON CONFLICT ("key") DO NOTHING;
