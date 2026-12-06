# Restore drill: dev PostgreSQL server

AIV-P2-034 (pilot gate, #148). Proves that the automated backups of the non-prod PostgreSQL server can be restored, and that what comes back is whole. Dev and test share one server in `rg-credalent-nonprod`, UAE North ([ADR-017](../adr/ADR-017-environments-and-telemetry.md) point 3); the restore covers both databases (`credalent_dev`, `credalent_test`). The data is synthetic.

**The owner runs every infrastructure command here** (CLAUDE.md rule 7). An agent never creates or deletes a server. The restore creates a **new** server and never touches the source; the only delete is of that new server, at the end.

## What the infrastructure gives

- Backups: automatic, in region, `geoRedundantBackup: 'Disabled'` ([`infra/modules/network.bicep`](../../infra/modules/network.bicep), AGENTS.md 1.10). Retention `backupRetentionDays = 7` for dev and test ([`infra/dev.bicepparam`](../../infra/dev.bicepparam)); the pilot's is 14 days ([pilot environment](pilot-environment.md)).
- Point-in-time restore: any moment inside the retention window, into a new server in the same region. A restore always creates a new server; it never overwrites the source (Microsoft Learn, "Backup and restore in Azure Database for PostgreSQL flexible server").
- The server has private access only (delegated subnet `snet-credalent-nonprod-psql` in `vnet-credalent-nonprod`) and Entra sign-in only. A private server restores only to private access, so the restore names the subnet and a private DNS zone.
- A restore does not copy server parameters (`max_connections` is 70 on the source, `azure.extensions` is `VECTOR`), firewall or network rules, alerts or logins. The drill checks the data, not the whole environment; the recovery steps below say what a real recovery would also redo.

## Before you start

1. `az login` with MFA, then `az account set -s <subscription>`.
2. Names (`<suffix>` is the 6 characters in the server name):

   ```sh
   RG=rg-credalent-nonprod
   SRC=psql-credalent-nonprod-<suffix>
   NEW=psql-credalent-nonprod-<suffix>-drill   # must be new; 3 to 63 chars, lowercase, digits, hyphens
   ```

3. Check the source and its window. Pick a restore point inside it, in UTC, at least a few minutes in the past:

   ```sh
   az postgres flexible-server show -g $RG -n $SRC --query "{state:state, retentionDays:backup.backupRetentionDays, earliest:backup.earliestRestoreDate, geo:backup.geoRedundantBackup, sku:sku.name, version:version}" -o table
   ```

   Expect `Ready`, retention 7, geo `Disabled`. Use `earliest` as the oldest possible restore point; for a first drill choose a point about an hour ago. Record it in the table below.

4. Note the time the restore starts (`date -u`). The tool does not report progress; the Activity log shows whether it is still running.

## Restore (the owner's command)

```sh
RESTORE_TIME=<UTC ISO 8601, for example 2026-12-07T09:00:00Z>
SNET=$(az network vnet subnet show -g $RG --vnet-name vnet-credalent-nonprod -n snet-credalent-nonprod-psql --query id -o tsv)
ZONE=$(az postgres flexible-server show -g $RG -n $SRC --query network.privateDnsZoneArmResourceId -o tsv)

az postgres flexible-server restore -g $RG -n $NEW --source-server $SRC \
  --restore-time "$RESTORE_TIME" --subnet "$SNET" --private-dns-zone "$ZONE" -o table
```

Notes:

- `--source-server` is the only required parameter; `--name` and `--resource-group` name the new server. `--restore-time` defaults to now. Do not pass `--geo-redundant-backup Enabled`: backups stay in region (the default is `Disabled`).
- `--private-dns-zone` is required when `--subnet` is given. The command reuses the source server's zone, `<SRC>.private.postgres.database.azure.com`, which the source's A record already uses; the new server adds its own record under a different name. If Azure refuses the shared zone, create a second private DNS zone linked to the VNet and pass its id instead, and record that here.
- Do not pass `--zone`, `--sku-name` or `--tier`: the new server takes the source's size (Burstable `Standard_B2ats_v2`), which is what a recovery would need.
- Expect minutes to a few hours; the time depends on the log to replay, not on the data size. Record the duration.
- Leave `--no-wait` off for the drill, so the command returns when the server is ready and the elapsed time is the duration.

Then check the state and give yourself access (Microsoft's documentation says nothing about Entra administrators being carried over, so check, and add yourself if the list is empty, as in [pilot environment](pilot-environment.md) step 8):

```sh
az postgres flexible-server show -g $RG -n $NEW --query "{state:state, fqdn:fullyQualifiedDomainName}" -o table
az postgres flexible-server microsoft-entra-admin list -g $RG -s $NEW -o table
# only if the list is empty:
az postgres flexible-server microsoft-entra-admin create -g $RG -s $NEW -i <your object id> -u <your sign-in name> -t User
```

## Verify

The server is reachable only from inside the VNet, with an Entra token as the password. Run the queries from a one-off execution of the migrate job with a `postgres:17-alpine` container, the way [`infra/scripts/bootstrap-db.sh`](../../infra/scripts/bootstrap-db.sh) does it (it takes the SQL file as its fourth argument but also needs the role ids; for the drill, copy its template and set `PGHOST` to the new server's `fqdn`, `PGDATABASE` to `credalent_dev`, then again to `credalent_test`). Take the output from Log Analytics (`ContainerAppConsoleLogs_CL`). Run **the same queries on the source** at the same time, as the same role, so the two outputs compare. Counts from the source will be higher by whatever was written after the restore point.

The Entra admin is not the app role. If a count on a workspace table reads 0 on both servers, the role is held back by row-level security (FORCE is on): that is the protection working, not a lost table; use `audit.entry` and the schema list below to judge, and record that.

1. **Row counts per schema** (exact, every table):

   ```sql
   SELECT schemaname AS schema, relname AS table,
          (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, relname), false, true, '')))[1]::text::bigint AS rows
   FROM pg_stat_user_tables
   ORDER BY 1, 2;
   ```

   Pass: every table that exists on the source exists on the restored server, and each count is at most the source's count (writes after the restore point account for the rest).

2. **Row-level security still forced on every workspace table** (AGENTS.md 3.4): none may appear.

   ```sql
   SELECT c.relnamespace::regnamespace AS schema, c.relname AS "table", c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
   FROM pg_class c
   JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'workspace_id' AND NOT a.attisdropped
   WHERE c.relkind IN ('r', 'p') AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
   ```

   Pass: zero rows. Also run it without the `WHERE` line once and record the number of workspace tables, the same on both servers.

3. **Latest audit row** (the audit log is append-only; the newest row should sit just before the restore point):

   ```sql
   SELECT max(occurred_at) AS latest_audit, count(*) AS entries FROM audit.entry;
   ```

   Pass: `latest_audit` is at or before `RESTORE_TIME` (plus clock skew of seconds), and close to it when the environment was in use. Note the gap.

4. **Roles and extension** (the roles live in the server, so the restore should carry them):

   ```sql
   SELECT rolname, rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname LIKE 'aivera\_%' ORDER BY 1;
   SELECT extname FROM pg_extension WHERE extname = 'vector';
   ```

   Pass: the same four roles as the source with `rolsuper`, `rolbypassrls` and `rolcreaterole` false, and `vector` present.

Do not copy rows, names or text from the restored server into a ticket or the record: counts, times and pass or fail only (AGENTS.md 1.1, 1.2).

## Record

One row per drill. A drill whose result is "not run" or "fail" stays in the table; do not delete it.

| Date (UTC)   | Who          | Source server | Restore point (UTC) | Duration     | Row counts   | RLS forced   | Latest audit row (UTC) | Result      | Notes        |
| ------------ | ------------ | ------------- | ------------------- | ------------ | ------------ | ------------ | ---------------------- | ----------- | ------------ |
| to be filled | to be filled | to be filled  | to be filled        | to be filled | to be filled | to be filled | to be filled           | not yet run | to be filled |

Basis of every figure: observed in the drill, once it has run. Until then each cell reads "not yet available".

## Clean up

Only after the record is written. This deletes the **restored** server, never the source; check the name twice.

```sh
test "$NEW" != "$SRC" && az postgres flexible-server delete -g $RG -n $NEW --yes
az postgres flexible-server list -g $RG --query "[].name" -o tsv
```

Expect only the source server in the list. Remove the one-off job execution's token if the template was copied (`az containerapp job secret remove ... --yes`, as the script's trap does). The shared private DNS zone and subnet stay; the deleted server's record leaves with it. The restored server costs while it exists: delete it the same day.

## If the source is lost for real (not part of the drill)

The same restore, with `--restore-time` before the loss, then: point the app's database host at the new server (a Bicep change to `postgresServerName` and an apply, the owner's), set `max_connections` to 70 and `azure.extensions` to `VECTOR`, add the Entra admin, and run `bootstrap-db.sh` only if the roles are missing. Deleting a server deletes its backups (Microsoft Learn): put a resource lock on the source before the pilot, and treat that as part of AIV-P5-010.
