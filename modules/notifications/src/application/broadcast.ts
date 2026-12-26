// The operator's messages and rules (AIV-P2-190 to AIV-P2-192). The console checks the operator's role before it calls
// any of these. Counts, ids and fixed words only leave here: never who was told, saw or pressed (ADR-028).
import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { log } from '@credalent/observability';
import { and, count, desc, eq, gt, gte, isNotNull, isNull, lte, or, sql, sum } from 'drizzle-orm';
import {
  assertSendable,
  BroadcastError,
  composeSchema,
  rolesReached,
  sendTime,
  statusOf,
  type Audience,
  type AudienceRole,
  type ComposeInput,
} from '../domain/broadcast.ts';
import { RULE_KEYS, ruleAt, RuleError, ruleChangeSchema, wordsProblem, type RuleKey } from '../domain/rules.ts';
import { readWords } from '../infrastructure/broadcastStore.ts';
import { notificationStore } from '../infrastructure/inboxStore.ts';
import { broadcast, broadcastWorkspace, rule, wording } from '../infrastructure/schema.ts';
import { addNotification } from './inbox.ts';

export type MemberRole = Exclude<AudienceRole, 'candidate'>;

export type BroadcastReads = {
  workspaceIds(): Promise<string[]>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** The active members with one of these roles; none where the workspace takes no new work. */
  members(tx: Tx, workspaceId: string, roles: readonly MemberRole[]): Promise<{ userId: string; role: MemberRole }[]>;
  /** The workspaces a known problem hit. */
  problemWorkspaces(problemId: string): Promise<string[]>;
  /** How many candidate accounts news can reach. */
  candidates(): Promise<number>;
};

/** One transaction on the platform tables: composition holds the pool, this code only the transaction. */
export type InTransaction = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

export type Broadcast = typeof broadcast.$inferSelect;
export const LIST_FILTERS = ['all', 'live', 'planned', 'sent'] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];
export const LIST_PAGE_SIZE = 10;

const memberRoles = (roles: readonly AudienceRole[]) => roles.filter((r): r is MemberRole => r !== 'candidate');

async function targets(reads: BroadcastReads, { scope, problemId, workspaceIds }: Audience): Promise<string[]> {
  if (scope === 'all') return reads.workspaceIds();
  if (scope === 'problem') return problemId ? reads.problemWorkspaces(problemId) : [];
  const known = new Set(await reads.workspaceIds());
  return [...new Set(workspaceIds)].filter((id) => known.has(id));
}

async function recipients(reads: BroadcastReads, audience: Audience): Promise<number> {
  const roles = rolesReached(audience);
  let total = roles.includes('candidate') ? await reads.candidates() : 0;
  const forMembers = memberRoles(roles);
  if (!forMembers.length) return total;
  for (const workspaceId of await targets(reads, audience))
    total += (await reads.inWorkspace(workspaceId, (tx) => reads.members(tx, workspaceId, forMembers))).length;
  return total;
}

const entry = (operatorId: string, id: string, b: { kind: string; expectedCount: number }) => ({
  actorId: operatorId,
  subject: { type: 'broadcast', id },
  after: { notificationKind: b.kind, recipients: b.expectedCount },
});

const lockedMessage = async (tx: Tx, id: string) => {
  const [found] = await tx.select().from(broadcast).where(eq(broadcast.id, id)).for('update');
  if (!found) throw new BroadcastError('not_found');
  return found;
};

export function broadcastConsole(ports: {
  inTx: InTransaction;
  audit: AuditContract;
  reads: BroadcastReads;
  now(): Date;
}) {
  const { inTx, audit, reads, now } = ports;

  /** The input checked, its time and how many people it is for; refused here before anything is written. */
  async function checked(raw: ComposeInput) {
    const input = composeSchema.parse(raw);
    const at = now();
    const sendAt = sendTime(input.at, at);
    if (input.at && sendAt <= at) throw new BroadcastError('past_time');
    const expectedCount = await recipients(reads, input);
    assertSendable(expectedCount);
    const { at: _at, roles, workspaceIds, problemId, ...words } = input;
    return {
      ...words,
      roles: rolesReached({ ...input, roles }),
      problemId: input.scope === 'problem' ? problemId : null,
      workspaceIds: input.scope === 'chosen' ? [...new Set(workspaceIds)] : [],
      sendAt,
      expectedCount,
    };
  }

  return {
    /** Per workspace, how many active members hold each role: the compose page counts with these. Numbers only. */
    async audienceCounts(): Promise<{
      workspaces: (Record<MemberRole, number> & { id: string })[];
      candidates: number;
    }> {
      const workspaces = [];
      for (const id of await reads.workspaceIds()) {
        const members = await reads.inWorkspace(id, (tx) =>
          reads.members(tx, id, ['admin', 'recruiter', 'hiring_owner']),
        );
        const n = (role: MemberRole) => members.filter((m) => m.role === role).length;
        workspaces.push({ id, admin: n('admin'), recruiter: n('recruiter'), hiring_owner: n('hiring_owner') });
      }
      return { workspaces, candidates: await reads.candidates() };
    },
    problemWorkspaces: (problemId: string) => reads.problemWorkspaces(problemId),

    async create(operatorId: string, raw: ComposeInput): Promise<string> {
      const values = await checked(raw);
      const id = uuidv7();
      await inTx(async (tx) => {
        await tx.insert(broadcast).values({ id, ...values, createdBy: operatorId, createdAt: now() });
        await audit.recordPlatform({ action: 'news.created', ...entry(operatorId, id, values) }, tx);
      });
      return id;
    },

    /** Only while it is planned: once the worker takes it, or its time passes, its words are what people get. */
    async change(operatorId: string, id: string, raw: ComposeInput): Promise<void> {
      const values = await checked(raw);
      await inTx(async (tx) => {
        const found = await lockedMessage(tx, id);
        // SAFETY: mutation check: removed this refusal -> "a planned message can be changed until it goes, and only the new words are sent" failed
        if (statusOf(found, now()) !== 'planned') throw new BroadcastError('not_planned');
        await tx.update(broadcast).set(values).where(eq(broadcast.id, id));
        await audit.recordPlatform({ action: 'news.changed', ...entry(operatorId, id, values) }, tx);
      });
    },

    /** Stops what has not gone and hides what nobody has read; ending it again changes nothing. */
    async end(operatorId: string, id: string): Promise<void> {
      await inTx(async (tx) => {
        const found = await lockedMessage(tx, id);
        if (found.endedAt) return;
        await tx.update(broadcast).set({ endedAt: now() }).where(eq(broadcast.id, id));
        await audit.recordPlatform({ action: 'news.ended', ...entry(operatorId, id, found) }, tx);
      });
    },

    async get(id: string): Promise<Broadcast | null> {
      const [found] = await inTx((tx) => tx.select().from(broadcast).where(eq(broadcast.id, id)));
      return found ?? null;
    },

    async list({ filter = 'all', page = 1 }: { filter?: ListFilter; page?: number } = {}) {
      const at = now();
      const due = lte(broadcast.sendAt, at);
      const open = isNull(broadcast.endedAt);
      const where = {
        all: undefined,
        live: and(open, due, or(isNull(broadcast.finishedAt), eq(broadcast.kind, 'act_now'))),
        planned: and(open, isNull(broadcast.startedAt), gt(broadcast.sendAt, at)),
        sent: isNotNull(broadcast.finishedAt),
      }[filter];
      return inTx(async (tx) => {
        const [total] = await tx.select({ n: count() }).from(broadcast).where(where);
        const rows = await tx
          .select()
          .from(broadcast)
          .where(where)
          .orderBy(desc(broadcast.sendAt), desc(broadcast.id))
          .offset((page - 1) * LIST_PAGE_SIZE)
          .limit(LIST_PAGE_SIZE);
        return { rows, total: total?.n ?? 0 };
      });
    },

    /** The last seven days of hand-written messages. */
    async week() {
      const at = now();
      const [found] = await inTx((tx) =>
        tx
          .select({
            messages: count(),
            sent: sum(broadcast.sentCount).mapWith(Number),
            seen: sum(broadcast.seenCount).mapWith(Number),
            pressed: sum(broadcast.pressedCount).mapWith(Number),
          })
          .from(broadcast)
          .where(and(gte(broadcast.sendAt, new Date(at.getTime() - 7 * 86_400_000)), lte(broadcast.sendAt, at))),
      );
      return {
        messages: found?.messages ?? 0,
        sent: found?.sent ?? 0,
        seen: found?.seen ?? 0,
        pressed: found?.pressed ?? 0,
      };
    },
  };
}

/**
 * The worker's fan-out: each due message, one workspace a transaction. The workspace's claim is written with its
 * notifications, so a retry, a crash halfway or a second worker never tells anyone twice. A workspace that fails leaves
 * the message unfinished and is tried again; one ended on the way stops the rest.
 */
export function broadcastSweep({ inTx, reads, now }: { inTx: InTransaction; reads: BroadcastReads; now(): Date }) {
  async function deliver(id: string, workspaceId: string): Promise<boolean> {
    return reads.inWorkspace(workspaceId, async (tx) => {
      const [b] = await tx.select().from(broadcast).where(eq(broadcast.id, id)).for('update');
      // SAFETY: mutation check: removed this return -> "ending a message stops the rest of the fan-out" failed
      if (!b || b.endedAt) return false;
      const claimed = await tx
        .insert(broadcastWorkspace)
        .values({ broadcastId: id, workspaceId, doneAt: now() })
        .onConflictDoNothing()
        .returning({ id: broadcastWorkspace.broadcastId });
      if (!claimed.length) return true;
      const members = await reads.members(tx, workspaceId, memberRoles(b.roles));
      const sent = await addNotification(notificationStore(tx), workspaceId, {
        userIds: members.map((m) => m.userId),
        subject: 'operator_message',
        kind: b.kind,
        groupKey: `operator_message:${id}`,
        refId: id,
        at: now(),
      });
      await tx
        .update(broadcast)
        .set({ sentCount: sql`${broadcast.sentCount} + ${sent}` })
        .where(eq(broadcast.id, id));
      return true;
    });
  }

  return async function sweep(): Promise<{ sent: number; failed: number }> {
    const swept = { sent: 0, failed: 0 };
    const due = await inTx((tx) =>
      tx
        .select()
        .from(broadcast)
        .where(and(isNull(broadcast.finishedAt), isNull(broadcast.endedAt), lte(broadcast.sendAt, now()))),
    );
    for (const b of due) {
      // Taken before anything is read from it: from here an edit is refused.
      await inTx((tx) =>
        tx
          .update(broadcast)
          .set({ startedAt: now() })
          .where(and(eq(broadcast.id, b.id), isNull(broadcast.startedAt), isNull(broadcast.endedAt))),
      );
      // Read again: an edit that committed just before the claim is what goes.
      const [claimed] = await inTx((tx) => tx.select().from(broadcast).where(eq(broadcast.id, b.id)));
      if (!claimed?.startedAt || claimed.sendAt > now()) continue;
      let failed = 0;
      const ids = memberRoles(claimed.roles).length ? await targets(reads, claimed) : [];
      for (const workspaceId of ids) {
        try {
          if (!(await deliver(b.id, workspaceId))) break;
        } catch (error) {
          failed++;
          log.warn(
            { area: 'notifications', 'workspace.id': workspaceId, 'error.type': (error as Error).name },
            'message not delivered to a workspace',
          );
        }
      }
      swept.failed += failed;
      if (failed) continue;
      await inTx((tx) => tx.update(broadcast).set({ finishedAt: now() }).where(eq(broadcast.id, b.id)));
      swept.sent++;
    }
    return swept;
  };
}

export type RuleView = { key: RuleKey; enabled: boolean; words: string | null };

export function ruleConsole({ inTx, audit, now }: { inTx: InTransaction; audit: AuditContract; now(): Date }) {
  return {
    async list(): Promise<RuleView[]> {
      return inTx(async (tx) => {
        const rows = new Map((await tx.select().from(rule)).map((r) => [r.key, r]));
        const words = await readWords(
          tx,
          [...rows.values()].flatMap((r) => r.wordingId ?? []),
        );
        return RULE_KEYS.map((key) => {
          const row = rows.get(key);
          return {
            key,
            enabled: row?.enabled ?? true,
            words: (row?.wordingId && words.get(row.wordingId)) || null,
          };
        });
      });
    },

    /** Turns a rule on or off, or saves new words for what it stores from now on. The same again changes nothing. */
    async change(operatorId: string, raw: { rule: RuleKey; enabled?: boolean; words?: string }): Promise<void> {
      const input = ruleChangeSchema.parse(raw);
      const { locked, unbuilt } = ruleAt(input.rule);
      // SAFETY: mutation check: removed this refusal -> "refuses to turn off a locked rule, ..." failed
      if (locked && input.enabled === false) throw new RuleError('locked');
      if (unbuilt) throw new RuleError('unbuilt');
      const text = input.words?.trim();
      const problem = input.words === undefined ? null : wordsProblem(input.rule, input.words);
      if (problem) throw new RuleError(problem);
      await inTx(async (tx) => {
        // Two operators changing one rule wait for each other.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.rule:${input.rule}`}, 0))`);
        const [found] = await tx.select().from(rule).where(eq(rule.key, input.rule));
        const before = found?.wordingId ? (await readWords(tx, [found.wordingId])).get(found.wordingId) : undefined;
        const enabled = input.enabled ?? found?.enabled ?? true;
        const reworded = text !== undefined && text !== before;
        if (enabled === (found?.enabled ?? true) && !reworded) return;
        const at = now();
        let wordingId = found?.wordingId ?? null;
        if (reworded) {
          wordingId = uuidv7();
          await tx.insert(wording).values({ id: wordingId, ruleKey: input.rule, words: text, createdAt: at });
        }
        const id = found?.id ?? uuidv7();
        await tx
          .insert(rule)
          .values({ id, key: input.rule, enabled, wordingId, updatedAt: at })
          .onConflictDoUpdate({ target: rule.key, set: { enabled, wordingId, updatedAt: at } });
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: 'notification_rule.changed',
            subject: { type: 'notification_rule', id },
            after: { ruleEnabled: enabled, ruleReworded: reworded },
          },
          tx,
        );
      });
    },
  };
}
