-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator. The settings
-- table has exactly one row, inserted by migration 0001: the app reads and updates it, never adds or removes one.
REVOKE INSERT, DELETE, TRUNCATE ON ops.platform_setting FROM aivera_app;

-- The business dashboard's records (AIV-P2-222) are added to and corrected, never deleted by the app.
REVOKE DELETE, TRUNCATE ON ops.business_month, ops.visit_day, ops.company_source FROM aivera_app;
