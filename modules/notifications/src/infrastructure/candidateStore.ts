import type { Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { and, desc, eq, inArray, isNull, lt, notExists, sql } from 'drizzle-orm';
import type { CandidateStore } from '../application/candidate.ts';
import type { SwitchableSubject } from '../domain/candidate.ts';
import { ruleOfCandidate } from '../domain/rules.ts';
import { readRule, readWords } from './broadcastStore.ts';
import { candidateChoice, candidateInboxIndex, candidateNotification } from './schema.ts';

const mine = (accountId: string) => eq(candidateNotification.accountId, accountId);

const one = (accountId: string, id: string) => and(mine(accountId), eq(candidateNotification.id, id));

/** One account's rows in `tx`; the account filter here and row-level security are the two layers (ADR-009). */
export function candidateStore(tx: Tx): CandidateStore {
  return {
    async all(accountId) {
      const rows = await tx
        .select()
        .from(candidateNotification)
        .where(mine(accountId))
        .orderBy(desc(candidateNotification.updatedAt), desc(candidateNotification.id));
      const words = await readWords(
        tx,
        rows.flatMap((r) => r.wordingId ?? []),
      );
      return rows.map((r) => ({ ...r, words: (r.wordingId && words.get(r.wordingId)) || null }));
    },
    async rule(subject) {
      const key = ruleOfCandidate(subject);
      return key ? readRule(tx, key) : { enabled: true, wordingId: null, enabledAt: null };
    },
    async insert(accountId, { key, subject, kind, applicationId, refId, version }, at, wordingId) {
      await tx.insert(candidateInboxIndex).values({ accountId }).onConflictDoNothing();
      await tx
        .insert(candidateNotification)
        .values({
          id: uuidv7(at.getTime()),
          accountId,
          key,
          subject,
          kind,
          applicationId,
          refId,
          version,
          updatedAt: at,
          wordingId,
        })
        .onConflictDoNothing();
    },
    async renew(accountId, id, version, at) {
      await tx
        .update(candidateNotification)
        .set({ version, changed: true, updatedAt: at, seenAt: null, clearedAt: null })
        .where(one(accountId, id));
    },
    async remove(accountId, ids) {
      await tx.delete(candidateNotification).where(and(mine(accountId), inArray(candidateNotification.id, ids)));
    },
    async setSeen(accountId, id, at) {
      await tx
        .update(candidateNotification)
        .set({ seenAt: at })
        .where(and(id ? one(accountId, id) : mine(accountId), isNull(candidateNotification.seenAt)));
    },
    async setCleared(accountId, id, at) {
      await tx.update(candidateNotification).set({ clearedAt: at }).where(one(accountId, id));
    },
    async choices(accountId) {
      const rows = await tx.select().from(candidateChoice).where(eq(candidateChoice.accountId, accountId));
      return Object.fromEntries(rows.map((r) => [r.subject, r.email])) as Partial<Record<SwitchableSubject, boolean>>;
    },
    async setChoice(accountId, subject, email, at) {
      await tx
        .insert(candidateChoice)
        .values({ accountId, subject, email, updatedAt: at })
        .onConflictDoUpdate({
          target: [candidateChoice.accountId, candidateChoice.subject],
          set: { email, updatedAt: at },
        });
    },
    async purge(accountId, before) {
      const gone = await tx
        .delete(candidateNotification)
        .where(and(mine(accountId), lt(candidateNotification.updatedAt, before)))
        .returning({ id: candidateNotification.id });
      await tx.delete(candidateInboxIndex).where(
        and(
          eq(candidateInboxIndex.accountId, accountId),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(candidateNotification)
              .where(mine(accountId)),
          ),
        ),
      );
      return gone.length;
    },
    async erase(accountId) {
      await tx.delete(candidateNotification).where(mine(accountId));
      await tx.delete(candidateChoice).where(eq(candidateChoice.accountId, accountId));
      await tx.delete(candidateInboxIndex).where(eq(candidateInboxIndex.accountId, accountId));
    },
  };
}
