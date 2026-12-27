import { sql, type SQL } from 'drizzle-orm';
import { pgPolicy, type AnyPgColumn, type AnyPgTable } from 'drizzle-orm/pg-core';
import type { Tx } from './client.ts';

/**
 * Rows visible and writable only when `column` equals the transaction's `setting`. `nullif` turns the `''` a pooled
 * connection reads after an earlier scoped transaction into null (no rows) instead of a uuid cast error.
 */
function settingPolicy(name: string, column: AnyPgColumn, setting: 'app.workspace_id' | 'app.candidate_account_id') {
  const matches = sql`${column} = nullif(current_setting(${sql.raw(`'${setting}'`)}, true), '')::uuid`;
  return pgPolicy(name, { for: 'all', using: matches, withCheck: matches });
}

/**
 * The row-level security policy every workspace-owned table carries (ADR-005): rows are visible and writable only
 * when `column` equals the transaction's `app.workspace_id`.
 * Use it in a table's extra config with `.enableRLS()`, plus a custom migration for FORCE ROW LEVEL SECURITY.
 * Imported as `@credalent/db/tenant-policy` because Drizzle Kit loads schemas as CommonJS (no import.meta).
 */
export function tenantPolicy(name: string, column: AnyPgColumn) {
  return settingPolicy(name, column, 'app.workspace_id');
}

/** The same for a candidate's own tables (ADR-009): keyed on the transaction's `app.candidate_account_id`. */
export function candidateAccountPolicy(name: string, column: AnyPgColumn) {
  return settingPolicy(name, column, 'app.candidate_account_id');
}

/**
 * Unset counts as 'all', unlike jobs.job's own policy: workers and public token pages set only `app.workspace_id`, and
 * only a member's context narrows (`setJobScope`, ADR-005 point 6).
 */
const everyJob = sql`coalesce(nullif(current_setting('app.job_scope', true), ''), 'all') = 'all'`;

// Restrictive, so it narrows the tenant policy and never widens it; the app role only (the relay and the public role
// read some of these tables without a job). The subquery runs under jobs.job's own job_scope policy.
const jobScoped = (name: string, matches: SQL) => {
  const either = sql`${everyJob} or ${matches}`;
  return pgPolicy(name, { as: 'restrictive', for: 'all', to: 'aivera_app', using: either, withCheck: either });
};

/** Job scope on a table with a `job_id` (AIV-P1-410); a row naming no job (a nullable column) is every job's. */
export function jobScopePolicy(name: string, jobId: AnyPgColumn) {
  const reached = sql`exists (select 1 from jobs.job j where j.id = ${jobId})`;
  return jobScoped(name, jobId.notNull ? reached : sql`${jobId} is null or ${reached}`);
}

/** The same for a child with no `job_id`: visible while its parent row (by `id`), itself job-scoped, is. */
export function parentScopePolicy(name: string, column: AnyPgColumn, parent: AnyPgTable) {
  return jobScoped(name, sql`exists (select 1 from ${parent} p where p.id = ${column})`);
}

/**
 * Runs `work` seeing every job, then puts the caller's job scope back. Only for what must be true of the whole
 * workspace whoever asks (a clash, a duplicate merge, "no other job has this"); the caller has authorised the action,
 * and nothing of another job's records may be returned to them.
 * Never run it beside another query on the same `tx` (`Promise.all`): that query would run with the widened scope.
 * It lifts the job scope only; `asWholeWorkspace` also lifts a grouped recruiter's person scope.
 */
export async function inWholeWorkspace<T>(tx: Tx, work: () => PromiseLike<T>): Promise<T> {
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  // Already `all`: nothing to put back, and two calls at once must not restore each other's `all`.
  if (before?.scope === 'all') return work();
  try {
    return await work();
  } finally {
    // After a failed statement the transaction is aborted and rolls back, scope and all: keep the first error.
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`).catch(() => {});
  }
}
