-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator. The feature master
-- is added to and edited by the operator console, never deleted from, and a feature's key never changes (AIV-P5-039):
-- the app may update every column except the key and the row's position and creation time.
REVOKE DELETE, TRUNCATE ON billing.feature FROM aivera_app;
REVOKE UPDATE ON billing.feature FROM aivera_app;
GRANT UPDATE (label, "group", type, routes, updated_at) ON billing.feature TO aivera_app;
