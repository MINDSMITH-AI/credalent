import { withWorkspace, type Db, type Tx } from '@credalent/db';
import { sql } from 'drizzle-orm';

/** Resolves once the app role waits on a row lock, so a race test never sleeps a fixed time (AIV-P1-575). */
export async function untilLockWait(admin: Db): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const [row] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity
        where wait_event_type = 'Lock' and usename = 'aivera_app' and datname = current_database()`,
    );
    if (Number(row?.n) > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('no backend waited on a lock');
}

/** A promise a test settles by hand, to hold a job at a known point without sleeping. */
export const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

/** Holds an interviewer's bookings as scheduling and a removal do (the interviews store's `lockInterviewers`). */
export const holdInterviewer = (tx: Tx, workspaceId: string, userId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`interviews.interviewer:${workspaceId}:${userId}`}, 0))`,
  );

/**
 * Runs `held` in a transaction on `db` and starts `late` on another connection while it is open; once `late` waits on a
 * lock, `then` runs in the first transaction, which commits. Resolves to what `late` threw or answered.
 */
export async function whileHeld(
  { admin, db, workspaceId }: { admin: Db; db: Db; workspaceId: string },
  held: (tx: Tx) => Promise<unknown>,
  late: () => Promise<unknown>,
  then: (tx: Tx) => Promise<unknown> = async () => undefined,
): Promise<unknown> {
  let waiting: Promise<unknown> | undefined;
  await withWorkspace(db, workspaceId, async (tx) => {
    await held(tx);
    waiting = late().catch((error: unknown) => error);
    await untilLockWait(admin);
    await then(tx);
  });
  return waiting;
}
