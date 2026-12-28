-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator. The settings
-- table has exactly one row, inserted by migration 0001: the app reads and updates it, never adds or removes one.
REVOKE INSERT, DELETE, TRUNCATE ON ops.platform_setting FROM aivera_app;
-- The business dashboard's records (AIV-P2-222) are added to and corrected, never deleted by the app.
REVOKE DELETE, TRUNCATE ON ops.business_month, ops.visit_day, ops.company_source FROM aivera_app;
-- A request for a second person's OK is kept as it was decided (AIV-P2-200): the app never removes one.
REVOKE UPDATE, DELETE, TRUNCATE ON ops.approval_request FROM aivera_app;
-- Only a decision is ever written to a stored request: its action, input and hash cannot change after it was asked.
GRANT UPDATE (decided_by, decision, decided_at, used_at) ON ops.approval_request TO aivera_app;
-- An invitation is kept as it ended (AIV-P2-202): accepted, taken back or left to expire; the app never removes one.
REVOKE DELETE, TRUNCATE ON ops.operator_invitation FROM aivera_app;
-- An operator's own bell row (AIV-P2-230) is made and updated, never removed by the app.
REVOKE DELETE, TRUNCATE ON ops.operator_bell FROM aivera_app;
-- A website role request (AIV-P5-016): only its status is ever written after it is stored; the daily job deletes it.
REVOKE UPDATE, TRUNCATE ON ops.role_request FROM aivera_app;
GRANT UPDATE (status, decided_by, decided_at) ON ops.role_request TO aivera_app;
-- The scoring model change log (AIV-P5-073): entries are never deleted, and a correction writes the sentence only.
REVOKE UPDATE, DELETE, TRUNCATE ON ops.model_change_log FROM aivera_app;
GRANT UPDATE (sentence) ON ops.model_change_log TO aivera_app;
