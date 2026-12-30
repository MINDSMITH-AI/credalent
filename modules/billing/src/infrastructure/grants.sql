-- Idempotent grants re-applied after every migrate (packages/db/src/migrate.ts), run as the migrator. The feature master
-- is added to and edited by the operator console, never deleted from, and a feature's key never changes (AIV-P5-039):
-- the app may update every column except the key and the row's position and creation time.
REVOKE DELETE, TRUNCATE ON billing.feature FROM aivera_app;
REVOKE UPDATE ON billing.feature FROM aivera_app;
GRANT UPDATE (label, "group", type, routes, updated_at) ON billing.feature TO aivera_app;

-- Plans (AIV-P5-027): an operator saves a draft, edits it (AIV-P5-077) and puts it on sale. A plan is never deleted,
-- and its id, audience and creation time never change. The trigger of migration 0013 refuses any change to a plan on
-- sale (a price change with notice is AIV-P5-072, #1388), but for the default mark (AIV-P5-042, migration 0016).
REVOKE DELETE, TRUNCATE ON billing.plan FROM aivera_app;
REVOKE UPDATE ON billing.plan FROM aivera_app;
GRANT UPDATE (name, description, pricing, price_amount_minor, yearly_price_amount_minor, currency, period, vat,
  trial_days, members_included, members_unlimited, live_jobs, live_jobs_unlimited, extra_member_amount_minor,
  eligibility, ends_after_months, on_sale_from, visibility, status, is_default, updated_at, deleted_at,
  deleted_by, delete_reason) ON billing.plan TO aivera_app;

-- What a plan says about each feature (AIV-P5-040): never updated. A draft's edit deletes and inserts the rows again;
-- the plan_feature_draft_only trigger refuses both for a plan that is not a draft.
-- DELETE is granted by name: this file used to revoke it, and a database that ran that keeps it revoked until granted.
REVOKE UPDATE, TRUNCATE ON billing.plan_feature FROM aivera_app;
GRANT DELETE ON billing.plan_feature TO aivera_app;

-- The VAT master is append-only (AIV-P5-074): the app adds versions and rules, never changes or removes one. The
-- triggers of the vat_frozen_seed migration refuse it for every role; this keeps the app role from even trying.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.vat_version, billing.vat_rule FROM aivera_app;

-- A workspace subscription (AIV-P5-028) is started and read, never removed: add-ons and overrides are their own records
-- (below) and a plan change is one too. What changes is its end (AIV-P5-079, set or taken back) and its soft delete
-- (AIV-P2-240): the app may set these columns only.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.workspace_subscription FROM aivera_app;
GRANT UPDATE (status, ends_on, trial_ended_on, deleted_at, deleted_by, delete_reason) ON billing.workspace_subscription TO aivera_app;

-- Its add-ons and overrides (AIV-P5-041) are saved with it: insert and read only until AIV-P5-057 (#1366) changes them.
GRANT SELECT, INSERT ON billing.subscription_addon, billing.subscription_override TO aivera_app;
REVOKE UPDATE, DELETE, TRUNCATE ON billing.subscription_addon, billing.subscription_override FROM aivera_app;

-- Usage meters (AIV-P5-045): what was counted is never changed or removed; a month's meter only gains counts.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.inbox FROM aivera_app;
REVOKE UPDATE, DELETE, TRUNCATE ON billing.usage_item FROM aivera_app;
REVOKE UPDATE, DELETE, TRUNCATE ON billing.usage_meter FROM aivera_app;
GRANT UPDATE (used, overage_units, overage_amount_minor, updated_at) ON billing.usage_meter TO aivera_app;

-- A change of plan or seats (AIV-P5-057) is added and read, never changed or removed: a later change supersedes it.
GRANT SELECT, INSERT ON billing.subscription_change TO aivera_app;
REVOKE UPDATE, DELETE, TRUNCATE ON billing.subscription_change FROM aivera_app;

-- Who pays for Plus (AIV-P2-222): added once, then only its end and the reason for it are written.
REVOKE UPDATE, DELETE, TRUNCATE ON billing.plus_member FROM aivera_app;
GRANT UPDATE (ended_on, leave_reason) ON billing.plus_member TO aivera_app;

-- Invoices (AIV-P5-046 to 051, 069): never deleted. A draft's lines are replaced when it is saved; the triggers of the
-- invoice guards migration refuse any change to an issued invoice or its lines.
REVOKE DELETE, TRUNCATE ON billing.finance_settings, billing.billing_details, billing.invoice, billing.invoice_series FROM aivera_app;
REVOKE UPDATE, TRUNCATE ON billing.invoice_line FROM aivera_app;
