import { sql } from 'drizzle-orm';
import type { Db, Tx } from './client.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `work` in a transaction with one row-level security setting (`setting` is a code constant, never input).
 * `set_config(..., true)` is transaction-local, so a pooled connection never carries it over.
 */
function withSetting<T>(
  db: Pick<Db, 'transaction'>,
  setting: 'app.workspace_id' | 'app.candidate_account_id',
  id: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config(${setting}, ${id}, true)`);
    return work(tx);
  });
}

/** Runs `work` in a transaction scoped to one workspace (ADR-005): the policies read `app.workspace_id`. */
export async function withWorkspace<T>(
  db: Pick<Db, 'transaction'>,
  workspaceId: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!UUID.test(workspaceId)) throw new Error('withWorkspace needs a workspace id (uuid)');
  return withSetting(db, 'app.workspace_id', workspaceId, work);
}

/**
 * Runs `work` in a transaction scoped to one candidate account (ADR-009): the candidate_accounts policies read
 * `app.candidate_account_id`. No workspace is set, so workspace-owned tables return nothing in it.
 */
export async function withCandidateAccount<T>(db: Db, accountId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(accountId)) throw new Error('withCandidateAccount needs a candidate account id (uuid)');
  return withSetting(db, 'app.candidate_account_id', accountId, work);
}

/**
 * Moves an open transaction into one workspace's scope, for a candidate's write that must commit with their account's
 * rows (AIV-P2-193). `workspaceId` comes from the account's own link, never from input.
 */
export async function scopeToWorkspace(tx: Tx, workspaceId: string): Promise<void> {
  if (!UUID.test(workspaceId)) throw new Error('scopeToWorkspace needs a workspace id (uuid)');
  await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
}

/** How many `asWholeWorkspace` calls are open in each transaction, and the scope the first of them found. */
const lifted = new WeakMap<Tx, { depth: number; before: string }>();

/**
 * Runs `work` with the person scope lifted, then puts the member's scope back (ADR-029 point 11): for what the
 * workspace does as itself inside the transaction of a recruiter in a group, such as matching an arrival to a person
 * they cannot see. Never for a read whose rows go back to the member.
 * Calls in one transaction may overlap (two reads started together): only the first lifts and only the last puts the
 * scope back, so an overlap can never leave it lifted or put it back early.
 */
export async function asWholeWorkspace<T>(tx: Tx, work: () => Promise<T>): Promise<T> {
  // Counted before the first await, so a second call started in the same tick sees the first.
  const open = lifted.get(tx) ?? { depth: 0, before: '' };
  lifted.set(tx, open);
  open.depth += 1;
  const first = open.depth === 1;
  try {
    if (first) {
      const [found] = await tx.execute<{ scope: string | null }>(
        sql`select current_setting('app.person_scope', true) as scope, set_config('app.person_scope', '', true)`,
      );
      open.before = found?.scope ?? '';
    }
    return await work();
  } finally {
    open.depth -= 1;
    // A failed statement has ended the transaction: there is no scope left to put back, and `work`'s error stands.
    if (open.depth === 0)
      await tx.execute(sql`select set_config('app.person_scope', ${open.before}, true)`).catch(() => undefined);
  }
}

/** Transactions that pass the same `key` take turns until each commits. */
export async function lockInTransaction(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}
