import type { Db } from '@credalent/db';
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
