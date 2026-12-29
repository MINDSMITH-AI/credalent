-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator, which owns the
-- tables. The candidate site reads published jobs as aivera_public (AIV-P3-002): the public columns of
-- jobs.public_job and nothing else, never job_id. The one private column is workspace_id (AIV-P3-008): the apply form
-- finds an open slug's workspace with it, then reads the job in that workspace's scoped transaction. `moderation`
-- (AIV-P5-026) is read so "No problem" can release a payment-flagged listing to search engines; it is never sent.
-- `appealed_at` (AIV-P5-062) is read by the operator bell's count only. The role is created outside migrations (local
-- packages/db/sql/roles.sql, Azure infra/sql/bootstrap-roles.sql), so until it exists this grants nothing.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aivera_public') THEN
    -- Revoke first, so this file is the whole set: a column taken off the list loses its grant.
    REVOKE ALL ON jobs.public_job FROM aivera_public;
    GRANT USAGE ON SCHEMA jobs TO aivera_public;
    GRANT SELECT (slug, title, job_type, descriptor, location, pay_min_minor, pay_max_minor, pay_currency, description,
      contract, work_pattern,
      competencies, posted_at, open, paused, listed, applications_open_on, applications_close_on, moderation, appealed_at,
      workspace_id)
      ON jobs.public_job TO aivera_public;
  END IF;
END $$;
