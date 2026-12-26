import type { Tx } from '@credalent/db';
import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { NotificationRow, NotificationStore } from '../application/inbox.ts';
import { RESTARTS_WHEN_SEEN } from '../domain/inbox.ts';
import { DEFAULT_CHOICES, type Choices } from '../domain/choices.ts';
import { ruleOfSubject } from '../domain/rules.ts';
import { countUp, readMessages, readRule, readWords } from './broadcastStore.ts';
import { broadcast, choice, notification as n } from './schema.ts';

// SAFETY: mutation check: dropped the userId condition -> "a choice is the member's own ..." failed
const myChoice = (workspaceId: string, userId: string) =>
  and(eq(choice.workspaceId, workspaceId), eq(choice.userId, userId));

/** A member's choices; the defaults where they never changed any. */
export async function readChoices(tx: Tx, workspaceId: string, userId: string): Promise<Choices> {
  const [row] = await tx.select().from(choice).where(myChoice(workspaceId, userId));
  return row ? { appOff: row.appOff, emailOff: row.emailOff, quiet: row.quiet, digest: row.digest } : DEFAULT_CHOICES;
}

const open = and(isNull(n.clearedAt), isNull(n.closedAt));
// Something was added since the last "needs you" email, or none went.
const untold = or(isNull(n.emailedAt), lt(n.emailedAt, n.updatedAt));
// SAFETY: mutation check: dropped the userId condition -> "a crafted write to another member's row ..." failed
const mine = (workspaceId: string, userId: string) => and(eq(n.workspaceId, workspaceId), eq(n.userId, userId));

// An ended message nobody had read is gone from the list, the bell, the banner and the email (AIV-P2-191).
// SAFETY: mutation check: made this `true` -> "ending a message stops the rest of the fan-out and takes away what nobody has read" failed
const notEnded = sql`not (${n.subject} = 'operator_message' and ${n.seenAt} is null and exists (
  select 1 from ${broadcast} where ${broadcast.id} = ${n.refId} and ${broadcast.endedAt} is not null))`;

// SAFETY: mutation check: removed the `or(job ...)` condition -> "Huda has nothing about another job ..." failed
// "Act now" from an operator comes through also where the member turned news off in the app (ADR-028).
const actNow = and(eq(n.subject, 'operator_message'), eq(n.kind, 'act_now'));

const visible = ({ workspaceId, userId, subjects, jobIds }: Parameters<NotificationStore['page']>[0]) =>
  and(
    mine(workspaceId, userId),
    // SAFETY: mutation check: removed `actNow` -> "act now comes through with news turned off" failed
    or(inArray(n.subject, subjects), actNow),
    or(isNull(n.jobId), jobIds.length ? inArray(n.jobId, [...jobIds]) : undefined),
    isNull(n.clearedAt),
    notEnded,
  );

// The same words as the partial unique index, so it is the conflict's arbiter.
const openGroup = sql`${n.clearedAt} is null and ${n.closedAt} is null`;
// Still open and nothing new since it was read, without holding a lock over the reads between. PostgreSQL keeps
// microseconds and a Date milliseconds, so the stored value is cut to what was read.
const unchanged = (row: NotificationRow) =>
  and(eq(n.id, row.id), open, sql`date_trunc('milliseconds', ${n.updatedAt}) = ${row.updatedAt.toISOString()}`);

/** The notifications table over a workspace-scoped transaction: the `workspace_id` filter and RLS both apply. */
export function notificationStore(tx: Tx): NotificationStore {
  const waiting = and(inArray(n.kind, ['needs_you', 'act_now']), isNull(n.closedAt));
  return {
    async add(row) {
      // News already seen starts again with this event; anything else adds up.
      const fresh = sql`(${n.seenAt} is not null and ${inArray(n.subject, [...RESTARTS_WHEN_SEEN])})`;
      await tx
        .insert(n)
        .values(row)
        .onConflictDoUpdate({
          target: [n.workspaceId, n.userId, n.groupKey],
          targetWhere: openGroup,
          set: {
            count: sql`case when ${fresh} then excluded.count else ${n.count} + excluded.count end`,
            kind: sql`excluded.kind`,
            // An id stays only while every event the row counts agrees on it.
            candidateId: sql`case when ${fresh} or ${n.candidateId} = excluded.candidate_id then excluded.candidate_id end`,
            refId: sql`case when ${fresh} or ${n.refId} = excluded.ref_id then excluded.ref_id end`,
            updatedAt: sql`excluded.updated_at`,
            // The words in force now, not those of the row's first event.
            wordingId: sql`excluded.wording_id`,
            // Something new in it: it is new again, and a new telling.
            seenAt: null,
            tellingId: sql`excluded.telling_id`,
            // Left out of email only when everything untold in the row has had the subject's own.
            ownEmailAt: sql`case when ${n.ownEmailAt} is null and ${n.seenAt} is null and ${untold} then null else excluded.own_email_at end`,
          },
        });
    },
    async addOnce(row) {
      const added = await tx
        .insert(n)
        .values(row)
        .onConflictDoNothing({ target: [n.workspaceId, n.userId, n.groupKey], where: openGroup })
        .returning({ id: n.id });
      return added.length > 0;
    },
    async hasGroup(workspaceId, userId, groupKey) {
      const [row] = await tx
        .select({ id: n.id })
        .from(n)
        .where(and(mine(workspaceId, userId), eq(n.groupKey, groupKey)))
        .limit(1);
      return !!row;
    },
    async jobIds(workspaceId, userId) {
      const rows = await tx
        .selectDistinct({ jobId: n.jobId })
        .from(n)
        .where(and(mine(workspaceId, userId), isNull(n.clearedAt)));
      return rows.flatMap((r) => r.jobId ?? []);
    },
    openWaiting: (workspaceId, userId, subjects) =>
      tx
        .select()
        .from(n)
        .where(and(mine(workspaceId, userId), or(inArray(n.subject, subjects), actNow), waiting, open, notEnded)),
    async close(workspaceId, rows, at) {
      const closed = await tx
        .update(n)
        .set({ closedAt: at })
        .where(and(eq(n.workspaceId, workspaceId), or(...rows.map(unchanged))))
        .returning({ id: n.id });
      return closed.length;
    },
    async setCount(workspaceId, row, left) {
      await tx
        .update(n)
        .set({ count: left })
        .where(and(eq(n.workspaceId, workspaceId), unchanged(row)));
    },
    async page(scope, tab, offset, limit) {
      const where = and(
        visible(scope),
        tab === 'needs_you' ? waiting : tab === 'good_to_know' ? eq(n.kind, 'good_to_know') : undefined,
      );
      const [total] = await tx.select({ total: count() }).from(n).where(where);
      const rows = await tx
        .select()
        .from(n)
        .where(where)
        .orderBy(desc(n.updatedAt), desc(n.id))
        .offset(offset)
        .limit(limit);
      return { rows, total: total?.total ?? 0 };
    },
    async find(workspaceId, userId, id) {
      const [row] = await tx
        .select()
        .from(n)
        .where(and(mine(workspaceId, userId), eq(n.id, id)))
        .for('update');
      return row ?? null;
    },
    async markSeen(scope, at, id, pressed) {
      const one = id ? eq(n.id, id) : undefined;
      const message = sql<string | null>`case when ${n.subject} = 'operator_message' then ${n.refId} end`;
      const seen = await tx
        .update(n)
        .set({ seenAt: at })
        .where(and(visible(scope), isNull(n.seenAt), one))
        .returning({ message });
      await countUp(
        tx,
        'seenCount',
        seen.map((r) => r.message),
      );
      if (!id || !pressed) return;
      // Once per row: pressing again, or after "mark all", counts no second time.
      const used = await tx
        .update(n)
        .set({ pressedAt: at })
        .where(and(visible(scope), isNull(n.pressedAt), one))
        .returning({ message });
      await countUp(
        tx,
        'pressedCount',
        used.map((r) => r.message),
      );
    },
    // An operator's message has no job and "act now" no switch, so nothing else of the member's is read here.
    async banner(workspaceId, userId) {
      const [row] = await tx
        .select()
        .from(n)
        .where(and(mine(workspaceId, userId), actNow, isNull(n.seenAt), isNull(n.clearedAt), notEnded))
        .orderBy(desc(n.updatedAt), desc(n.id))
        .limit(1);
      return row ?? null;
    },
    async words(rows) {
      const messages = await readMessages(
        tx,
        rows.flatMap((r) => (r.subject === 'operator_message' && r.refId ? [r.refId] : [])),
      );
      const words = await readWords(
        tx,
        rows.flatMap((r) => r.wordingId ?? []),
      );
      return rows.map((r) => ({
        ...r,
        message: (r.refId && messages.get(r.refId)) || null,
        words: (r.wordingId && words.get(r.wordingId)) || null,
      }));
    },
    async rule(subject) {
      const key = ruleOfSubject(subject);
      return key ? readRule(tx, key) : { enabled: true, wordingId: null };
    },
    async setCleared(workspaceId, id, at) {
      await tx
        .update(n)
        .set({ clearedAt: at })
        .where(and(eq(n.workspaceId, workspaceId), eq(n.id, id)));
    },
    async mergeIntoOpen(row) {
      // Seen news is not counted again, as a new event would not have counted it (`add`).
      const counted = !(row.seenAt && RESTARTS_WHEN_SEEN.includes(row.subject));
      const [other] = await tx
        .update(n)
        .set(
          counted
            ? {
                count: sql`${n.count} + ${row.count}`,
                candidateId: sql`case when ${n.candidateId} = ${row.candidateId} then ${n.candidateId} end`,
                refId: sql`case when ${n.refId} = ${row.refId} then ${n.refId} end`,
              }
            : { count: sql`${n.count}` },
        )
        .where(and(mine(row.workspaceId, row.userId), eq(n.groupKey, row.groupKey), ne(n.id, row.id), open))
        .returning({ id: n.id });
      if (other)
        await tx.delete(n).where(and(eq(n.workspaceId, row.workspaceId), eq(n.id, row.id), isNotNull(n.clearedAt)));
      return !!other;
    },
    readChoices: (workspaceId, userId) => readChoices(tx, workspaceId, userId),
    async saveChoices(workspaceId, userId, choices, at) {
      await tx
        .insert(choice)
        .values({ workspaceId, userId, ...choices, updatedAt: at })
        .onConflictDoUpdate({ target: [choice.workspaceId, choice.userId], set: { ...choices, updatedAt: at } });
    },
    async markEmailed(workspaceId, userId, ids, at) {
      await tx
        .update(n)
        .set({ emailedAt: at })
        .where(and(mine(workspaceId, userId), inArray(n.id, ids), untold));
    },
    async markOwnEmail(workspaceId, userId, subject, refId, at) {
      await tx
        .update(n)
        .set({ ownEmailAt: at })
        .where(and(mine(workspaceId, userId), eq(n.subject, subject), eq(n.refId, refId), open));
    },
    async unsentMembers(workspaceId, since) {
      const rows = await tx
        .selectDistinct({ userId: n.userId })
        .from(n)
        .where(
          and(
            eq(n.workspaceId, workspaceId),
            waiting,
            open,
            isNull(n.seenAt),
            untold,
            gt(n.updatedAt, since),
            notEnded,
          ),
        );
      return rows.map((r) => r.userId);
    },
    async emailedSince(workspaceId, userId, since) {
      const [row] = await tx
        .select({ id: n.id })
        .from(n)
        .where(and(mine(workspaceId, userId), eq(n.kind, 'needs_you'), gte(n.emailedAt, since)))
        .limit(1);
      return !!row;
    },
    async purge(workspaceId, before) {
      const gone = await tx
        .delete(n)
        .where(and(eq(n.workspaceId, workspaceId), lt(n.updatedAt, before)))
        .returning({ id: n.id });
      return gone.length;
    },
  };
}
