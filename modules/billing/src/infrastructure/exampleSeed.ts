// The business seed's only way in (AIV-P2-225). Every row it writes is marked `example`; it never updates one.
import type { Tx } from '@credalent/db/client';
import type { PlusSales } from '../domain/sales.ts';
import { plusMember } from './schema.ts';

/** One batch, in the caller's transaction. */
export async function insertExamplePlusMembers(tx: Tx, members: readonly Omit<PlusSales, 'example'>[]): Promise<void> {
  await tx
    .insert(plusMember)
    .values(members.map((m) => ({ ...m, example: true })))
    .onConflictDoNothing();
}
