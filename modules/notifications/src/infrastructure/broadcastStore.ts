// The platform rows of operator messages and automatic rules, over any transaction (they have no row-level security).
import type { Tx } from '@credalent/db';
import { and, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { RuleKey } from '../domain/rules.ts';
import { broadcast, broadcastRecipient, rule, wording } from './schema.ts';

export type RuleState = { enabled: boolean; wordingId: string | null; enabledAt: Date | null };

/** A rule nobody changed is on, in the app's own words. */
export async function readRule(tx: Tx, key: RuleKey): Promise<RuleState> {
  const [row] = await tx
    .select({ enabled: rule.enabled, wordingId: rule.wordingId, enabledAt: rule.enabledAt })
    .from(rule)
    .where(eq(rule.key, key));
  return row ?? { enabled: true, wordingId: null, enabledAt: null };
}

export async function readWords(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await tx
    .select({ id: wording.id, words: wording.words })
    .from(wording)
    .where(inArray(wording.id, [...ids]));
  return new Map(rows.map((r) => [r.id, r.words]));
}

const content = { id: broadcast.id, title: broadcast.title, body: broadcast.body, button: broadcast.button };

export async function readMessages(tx: Tx, ids: readonly string[]) {
  if (!ids.length) return new Map<string, { title: string; body: string; button: string; target: TargetOf }>();
  const rows = await tx
    .select({ ...content, target: broadcast.target })
    .from(broadcast)
    .where(inArray(broadcast.id, [...ids]));
  return new Map(rows.map(({ id, ...message }) => [id, message]));
}
type TargetOf = (typeof broadcast.$inferSelect)['target'];

/** Counts only: how many turned seen or were pressed, never who. */
export async function countUp(tx: Tx, column: 'seenCount' | 'pressedCount', ids: readonly (string | null)[]) {
  const per = new Map<string, number>();
  for (const id of ids) if (id) per.set(id, (per.get(id) ?? 0) + 1);
  // Always in one order, so two people reading the same two messages never wait on each other in a circle.
  for (const [id, n] of [...per].toSorted(([a], [b]) => a.localeCompare(b)))
    await tx
      .update(broadcast)
      .set({ [column]: sql`${broadcast[column]} + ${n}` })
      .where(eq(broadcast.id, id));
}

/** Drops who was told for every message that went before `before`. */
export const forgetRecipients = (tx: Tx, before: Date) =>
  tx.delete(broadcastRecipient).where(
    inArray(
      broadcastRecipient.broadcastId,
      // Only a message that can send no more: one still going keeps who it has told.
      tx
        .select({ id: broadcast.id })
        .from(broadcast)
        .where(and(lt(broadcast.sendAt, before), or(isNotNull(broadcast.finishedAt), isNotNull(broadcast.endedAt)))),
    ),
  );
