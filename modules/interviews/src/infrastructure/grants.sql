-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator, which owns the
-- tables. The candidate's "choose a time" page (AIV-P1-312) finds a link's workspace as aivera_public: the hash and
-- workspace of interviews.time_offers, interviews.candidate_links (the interview page, AIV-P1-199) and
-- interviews.live_task_attempt (the live task page, AIV-P2-055) and nothing else in this schema. Everything the page
-- shows is then read in that workspace's scoped transaction as aivera_app. The role is created outside migrations (local
-- packages/db/sql/roles.sql, Azure infra/sql/bootstrap-roles.sql), so until it exists this grants nothing.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'aivera_public') THEN
    -- Revoke first, so this file is the whole set: a column taken off the list loses its grant.
    REVOKE ALL ON interviews.time_offers, interviews.candidate_links, interviews.live_task_attempt FROM aivera_public;
    GRANT USAGE ON SCHEMA interviews TO aivera_public;
    GRANT SELECT (token_hash, workspace_id)
      ON interviews.time_offers, interviews.candidate_links, interviews.live_task_attempt TO aivera_public;
  END IF;
END $$;
