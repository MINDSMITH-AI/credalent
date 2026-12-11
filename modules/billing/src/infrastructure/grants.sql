-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator. The feature master
-- is added to and edited by the operator console, never deleted from, and a feature's key never changes (AIV-P5-039):
-- the app may update every column except the key and the row's position and creation time.
REVOKE DELETE, TRUNCATE ON billing.feature FROM aivera_app;
REVOKE UPDATE ON billing.feature FROM aivera_app;
GRANT UPDATE (label, "group", type, routes, updated_at) ON billing.feature TO aivera_app;

-- Plans (AIV-P5-027): an operator saves a draft and puts it on sale, nothing else. A saved plan's content never changes
-- and a plan is never deleted (editing a draft is #1407 (AIV-P5-077); a price change on a plan on sale is AIV-P5-072, #1388).
REVOKE DELETE, TRUNCATE ON billing.plan FROM aivera_app;
REVOKE UPDATE ON billing.plan FROM aivera_app;
GRANT UPDATE (status, updated_at) ON billing.plan TO aivera_app;

-- What a plan says about each feature (AIV-P5-040) is saved with the plan and never changes or goes: insert and read only.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.plan_feature FROM aivera_app;

-- The VAT master is append-only (AIV-P5-074): the app adds versions and rules, never changes or removes one. The
-- triggers of the vat_frozen_seed migration refuse it for every role; this keeps the app role from even trying.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.vat_version, billing.vat_rule FROM aivera_app;

-- A workspace subscription (AIV-P5-028) is started and read, never changed or removed: add-ons and overrides are their own
-- records (AIV-P5-041, #1355), and ending one is AIV-P5-017 (#298).
REVOKE UPDATE, DELETE, TRUNCATE ON billing.workspace_subscription FROM aivera_app;
