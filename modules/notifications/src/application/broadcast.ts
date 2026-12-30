// The operator's messages and rules (AIV-P2-190 to AIV-P2-192). The console checks the operator's role before it calls
// any of these. Counts, ids and fixed words only leave here: never who was told, saw or pressed (ADR-028).
import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { log } from '@credalent/observability';
import {
  and,
  arrayContains,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import { z } from 'zod';
import {
  assertAudience,
  assertSendable,
  BroadcastError,
  composeSchema,
  rolesReached,
  sendTime,
  SECOND_PERSON_OVER,
  SMALL_AUDIENCE,
  statusOf,
  type Audience,
  type AudienceRole,
  type ComposeInput,
} from '../domain/broadcast.ts';
import { daysBefore, KEPT_DAYS } from '../domain/inbox.ts';
import { RULE_KEYS, ruleAt, RuleError, ruleChangeSchema, wordsProblem, type RuleKey } from '../domain/rules.ts';
import { readWords } from '../infrastructure/broadcastStore.ts';
import { notificationStore } from '../infrastructure/inboxStore.ts';
import { broadcast, broadcastRecipient, rule, wording } from '../infrastructure/schema.ts';
import { addNotification } from './inbox.ts';

export type MemberRole = Exclude<AudienceRole, 'candidate'>;

export type BroadcastReads = {
  workspaceIds(): Promise<string[]>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** The active members with one of these roles; none where the workspace takes no new work. */
  members(tx: Tx, workspaceId: string, roles: readonly MemberRole[]): Promise<{ userId: string; role: MemberRole }[]>;
  /** The workspaces a known problem hit. */
  problemWorkspaces(problemId: string): Promise<string[]>;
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

/**
 * How many people it reaches: a member of two workspaces is one. With `unread`, a workspace that cannot be read is
 * reported there and left out of the count instead of failing it.
 */
async function recipients(
  reads: BroadcastReads,
  audience: Audience,
  unread?: (workspaceId: string, error: unknown) => void,
): Promise<number> {
  const forMembers = memberRoles(rolesReached(audience));
  if (!forMembers.length) return 0;
  const people = new Set<string>();
  for (const workspaceId of await targets(reads, audience)) {
    try {
      const members = await reads.inWorkspace(workspaceId, (tx) => reads.members(tx, workspaceId, forMembers));
      for (const member of members) people.add(member.userId);
    } catch (error) {
      if (!unread) throw error;
      unread(workspaceId, error);
    }
  }
  return people.size;
}

/** What the audit log says of a message: never its words, and who only as roles. */
const entry = (
  operatorId: string,
  id: string,
  b: { kind: string; expectedCount: number; roles: string[]; scope: string; service: boolean },
) => ({
  actorId: operatorId,
  subject: { type: 'broadcast', id },
  after: {
    notificationKind: b.kind,
    recipients: b.expectedCount,
    audienceRoles: b.roles.join(' '),
    audienceScope: b.scope,
    serviceNews: b.service,
  },
});

/** Only while it is planned or held with nobody told: once the worker takes it, its words are what people get. */
function assertChangeable(found: Broadcast, now: Date): void {
  // SAFETY: mutation check: removed this refusal -> "a planned message can be changed until it goes, and only the new words are sent" failed
  if (!['planned', 'held'].includes(statusOf(found, now))) throw new BroadcastError('not_planned');
  // Held part way, some were told and read these words from this row (#1941).
  // SAFETY: mutation check: removed this refusal -> "a message held part way cannot be changed ..." failed
  if (found.sentCount > 0) throw new BroadcastError('not_planned');
}

/**
 * A second operator's agreement (AIV-P2-226), run first in the send's own transaction so both commit or neither does.
 * It throws when the agreement cannot be used. Only with it may a message be for more than 500 people.
 */
export type Agreed = (tx: Tx) => Promise<void>;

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
  async function checked(raw: ComposeInput, agreed: boolean) {
    const input = composeSchema.parse(raw);
    const at = now();
    const sendAt = sendTime(input.at, at);
    if (input.at && sendAt <= at) throw new BroadcastError('past_time');
    assertAudience(input.roles, input.target);
    const expectedCount = await recipients(reads, input);
    assertSendable(expectedCount, agreed);
    const { at: _at, roles, workspaceIds, problemId, ...words } = input;
    return {
      ...words,
      roles: rolesReached({ ...input, roles }),
      problemId: input.scope === 'problem' ? problemId : null,
      workspaceIds: input.scope === 'chosen' ? [...new Set(workspaceIds)] : [],
      sendAt,
      expectedCount,
      // Whether a second person agreed to this save, written by every save, so new words or a new audience never keep
      // an old agreement. Not "is it over 500 now": agreed at 498 people, it still goes in full when it has grown to
      // 503 by its time. The worker sends in full only a row that has it.
      secondPersonAgreed: agreed,
    };
  }

  return {
    /**
     * Per workspace, the active members of each role as numbers made up for this one answer: the compose page counts
     * people once across workspaces and no id leaves the server.
     */
    async audienceCounts(): Promise<(Record<MemberRole, number[]> & { id: string })[]> {
      const numbers = new Map<string, number>();
      const workspaces = [];
      for (const id of await reads.workspaceIds()) {
        const members = await reads.inWorkspace(id, (tx) =>
          reads.members(tx, id, ['admin', 'recruiter', 'hiring_owner']),
        );
        const of = (role: MemberRole) =>
          members
            .filter((m) => m.role === role)
            .map((m) => numbers.get(m.userId) ?? numbers.set(m.userId, numbers.size).size - 1);
        workspaces.push({ id, admin: of('admin'), recruiter: of('recruiter'), hiring_owner: of('hiring_owner') });
      }
      return workspaces;
    },
    problemWorkspaces: (problemId: string) => reads.problemWorkspaces(problemId),

    /**
     * How many people the message is for now, once it is checked as a save checks it, without the 500 limit: what the
     * console decides with, before a second person is asked and for their preview. With `id`, the planned message it
     * would change must still be changeable. Writes nothing.
     */
    async expected(raw: ComposeInput, id: string | null = null): Promise<number> {
      const { expectedCount } = await checked(raw, true);
      if (id !== null) {
        const [found] = await inTx((tx) => tx.select().from(broadcast).where(eq(broadcast.id, id)));
        if (!found) throw new BroadcastError('not_found');
        assertChangeable(found, now());
      }
      return expectedCount;
    },

    /** More than 500 people only with `agreed`, the second person's agreement, which runs first in the transaction. */
    async create(operatorId: string, raw: ComposeInput, agreed?: Agreed): Promise<string> {
      const values = await checked(raw, agreed !== undefined);
      const id = uuidv7();
      await inTx(async (tx) => {
        await agreed?.(tx);
        await tx.insert(broadcast).values({ id, ...values, createdBy: operatorId, createdAt: now() });
        await audit.recordPlatform({ action: 'news.created', ...entry(operatorId, id, values) }, tx);
      });
      return id;
    },

    /**
     * Only while it is planned or held: once the worker takes it, or its time passes, its words are what people get.
     * An earlier agreement does not carry over: more than 500 people needs `agreed` again, for this change.
     */
    async change(operatorId: string, id: string, raw: ComposeInput, agreed?: Agreed): Promise<void> {
      const values = await checked(raw, agreed !== undefined);
      await inTx(async (tx) => {
        await agreed?.(tx);
        const found = await lockedMessage(tx, id);
        assertChangeable(found, now());
        await tx
          .update(broadcast)
          .set({ ...values, heldAt: null, startedAt: null, deliveredWorkspaceIds: [] })
          .where(eq(broadcast.id, id));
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

    async list({
      filter = 'all',
      page = 1,
      workspaceId,
    }: { filter?: ListFilter; page?: number; workspaceId?: string } = {}) {
      // One company's (AIV-P2-245): to everyone, to it by name, or already told (a known problem's). Another
      // company's by name is never among them.
      // SAFETY: mutation check: made this `undefined` -> "a company’s messages: to everyone, to it by name, and a known problem’s once it was told" failed
      const company =
        workspaceId === undefined
          ? undefined
          : or(
              eq(broadcast.scope, 'all'),
              and(eq(broadcast.scope, 'chosen'), arrayContains(broadcast.workspaceIds, [z.uuid().parse(workspaceId)])),
              arrayContains(broadcast.deliveredWorkspaceIds, [z.uuid().parse(workspaceId)]),
            );
      const at = now();
      const due = lte(broadcast.sendAt, at);
      const open = isNull(broadcast.endedAt);
      // Held part way it has gone to some people: it is among the sent, and live while its banner shows.
      const stoppedPartWay = and(isNotNull(broadcast.heldAt), gt(broadcast.sentCount, 0));
      const where = {
        all: undefined,
        live: and(
          open,
          due,
          or(
            and(isNull(broadcast.heldAt), or(isNull(broadcast.finishedAt), eq(broadcast.kind, 'act_now'))),
            and(stoppedPartWay, eq(broadcast.kind, 'act_now')),
          ),
        ),
        planned: and(
          open,
          isNull(broadcast.startedAt),
          eq(broadcast.sentCount, 0),
          or(isNotNull(broadcast.heldAt), gt(broadcast.sendAt, at)),
        ),
        sent: or(isNotNull(broadcast.finishedAt), stoppedPartWay),
      }[filter];
      return inTx(async (tx) => {
        const [total] = await tx.select({ n: count() }).from(broadcast).where(and(company, where));
        // Counts only, never who (ADR-028).
        // SAFETY: mutation check: added the recipients' ids to each row -> "counts who saw and pressed it once each ..." failed
        const rows = await tx
          .select()
          .from(broadcast)
          .where(and(company, where))
          .orderBy(desc(broadcast.sendAt), desc(broadcast.id))
          .offset((page - 1) * LIST_PAGE_SIZE)
          .limit(LIST_PAGE_SIZE);
        // Said on every page, wherever the held row is.
        const [held] = await tx
          .select({
            untold: sql<number>`count(*) filter (where ${eq(broadcast.sentCount, 0)})`.mapWith(Number),
            partly: sql<number>`count(*) filter (where ${gt(broadcast.sentCount, 0)})`.mapWith(Number),
          })
          .from(broadcast)
          .where(and(company, isNotNull(broadcast.heldAt), isNull(broadcast.endedAt)));
        return {
          rows,
          total: total?.n ?? 0,
          held: (held?.untold ?? 0) > 0,
          stopped: (held?.partly ?? 0) > 0,
        };
      });
    },

    /**
     * The last seven days of hand-written messages. Seen and pressed count only those told to `SMALL_AUDIENCE` or more
     * (`counted` people), so a smaller one's figures cannot be worked out from the total.
     */
    async week() {
      const at = now();
      const enough = gte(broadcast.sentCount, SMALL_AUDIENCE);
      const [found] = await inTx((tx) =>
        tx
          .select({
            messages: count(),
            sent: sum(broadcast.sentCount).mapWith(Number),
            counted: sql<number>`coalesce(sum(${broadcast.sentCount}) filter (where ${enough}), 0)`.mapWith(Number),
            seen: sql<number>`coalesce(sum(${broadcast.seenCount}) filter (where ${enough}), 0)`.mapWith(Number),
            pressed: sql<number>`coalesce(sum(${broadcast.pressedCount}) filter (where ${enough}), 0)`.mapWith(Number),
          })
          .from(broadcast)
          .where(and(gte(broadcast.sendAt, new Date(at.getTime() - 7 * 86_400_000)), lte(broadcast.sendAt, at))),
      );
      return {
        messages: found?.messages ?? 0,
        sent: found?.sent ?? 0,
        counted: found?.counted ?? 0,
        seen: found?.seen ?? 0,
        pressed: found?.pressed ?? 0,
      };
    },
  };
}

/**
 * The worker's fan-out: each due message, one workspace a transaction. Who has been told is written with their
 * notifications, once per person, so a retry, a crash halfway or a second worker never tells anyone twice. A workspace
 * that fails leaves the message unfinished and is tried again without holding back the rest or the other messages; one
 * ended on the way stops the rest.
 */
/** Stops it before the next person: past what one operator may send. */
const hold = (tx: Tx, id: string, at: Date) =>
  tx.update(broadcast).set({ heldAt: at, startedAt: null }).where(eq(broadcast.id, id));

const logUnreached = (message: string) => (workspaceId: string, error: unknown) =>
  log.warn({ area: 'notifications', 'workspace.id': workspaceId, 'error.type': (error as Error).name }, message);

export function broadcastSweep({ inTx, reads, now }: { inTx: InTransaction; reads: BroadcastReads; now(): Date }) {
  async function deliver(id: string, workspaceId: string): Promise<boolean> {
    return reads.inWorkspace(workspaceId, async (tx) => {
      const [b] = await tx.select().from(broadcast).where(eq(broadcast.id, id)).for('update');
      // SAFETY: mutation check: removed this return -> "ending a message stops the rest of the fan-out ..." failed
      if (!b || b.endedAt) return false;
      // SAFETY: mutation check: removed this return -> "a retry tells no later joiner of a workspace already told" failed
      if (b.deliveredWorkspaceIds.includes(workspaceId)) return true;
      const delivered = sql`array_append(${broadcast.deliveredWorkspaceIds}, ${workspaceId}::uuid)`;
      const members = await reads.members(tx, workspaceId, memberRoles(b.roles));
      // In one order, so two writers never wait on each other in a circle.
      const userIds = [...new Set(members.map((m) => m.userId))].toSorted();
      if (!userIds.length) {
        await tx.update(broadcast).set({ deliveredWorkspaceIds: delivered }).where(eq(broadcast.id, id));
        return true;
      }
      // Counted again with who was really told: a workspace the first count could not read must not take it past 500.
      const [told] = await tx
        .select({ n: count() })
        .from(broadcastRecipient)
        .where(eq(broadcastRecipient.broadcastId, id));
      const known = await tx
        .select({ n: count() })
        .from(broadcastRecipient)
        .where(and(eq(broadcastRecipient.broadcastId, id), inArray(broadcastRecipient.userId, userIds)));
      // SAFETY: mutation check: removed this hold -> "a workspace the count could not read cannot take it past 500" failed
      // A second person agreed to this audience (AIV-P2-226): it goes in full, also when it has grown since.
      if (!b.secondPersonAgreed && (told?.n ?? 0) + userIds.length - (known[0]?.n ?? 0) > SECOND_PERSON_OVER) {
        await hold(tx, id, now());
        return false;
      }
      // shortcut: once per person, with the row in the first workspace delivered, so someone in two sees it only there;
      // when a member asks for it in both, keep one recipient row and add a notification per workspace.
      const unTold = await tx
        .insert(broadcastRecipient)
        .values(userIds.map((userId) => ({ broadcastId: id, userId })))
        .onConflictDoNothing()
        .returning({ userId: broadcastRecipient.userId });
      const sent = await addNotification(notificationStore(tx), workspaceId, {
        userIds: unTold.map((r) => r.userId),
        subject: 'operator_message',
        kind: b.kind,
        groupKey: `operator_message:${id}`,
        refId: id,
        at: now(),
      });
      await tx
        .update(broadcast)
        .set({ sentCount: sql`${broadcast.sentCount} + ${sent}`, deliveredWorkspaceIds: delivered })
        .where(eq(broadcast.id, id));
      return true;
    });
  }

  /** Before anyone is told: the audience as it is today, against what one operator may send. */
  async function heldBack(b: Broadcast): Promise<boolean> {
    const [first] = await inTx((tx) =>
      tx.select().from(broadcastRecipient).where(eq(broadcastRecipient.broadcastId, b.id)).limit(1),
    );
    // SAFETY: mutation check: returned false -> "a planned send that has grown past 500 is held" failed
    if (
      b.secondPersonAgreed ||
      first ||
      (await recipients(reads, b, logUnreached('workspace not counted'))) <= SECOND_PERSON_OVER
    )
      return false;
    await inTx((tx) => hold(tx, b.id, now()));
    return true;
  }

  async function send(id: string, swept: { sent: number; failed: number }): Promise<void> {
    // Taken before anything is read from it: from here an edit is refused. Only if it is still due, so one moved to
    // later in between stays a planned message.
    await inTx((tx) =>
      tx
        .update(broadcast)
        .set({ startedAt: now() })
        .where(
          and(
            eq(broadcast.id, id),
            isNull(broadcast.startedAt),
            isNull(broadcast.endedAt),
            isNull(broadcast.heldAt),
            // SAFETY: mutation check: removed this condition -> "a message moved to later while it is taken ..." failed
            lte(broadcast.sendAt, now()),
          ),
        ),
    );
    // Read again: an edit that committed just before the claim is what goes.
    const [b] = await inTx((tx) => tx.select().from(broadcast).where(eq(broadcast.id, id)));
    if (!b?.startedAt || b.endedAt || (await heldBack(b))) return;
    let failed = 0;
    const ids = memberRoles(b.roles).length ? await targets(reads, b) : [];
    for (const workspaceId of ids) {
      try {
        if (!(await deliver(id, workspaceId))) break;
      } catch (error) {
        failed++;
        logUnreached('message not delivered to a workspace')(workspaceId, error);
      }
    }
    swept.failed += failed;
    if (failed) return;
    // Not where it stopped part way: held or ended.
    const done = await inTx((tx) =>
      tx
        .update(broadcast)
        .set({ finishedAt: now() })
        .where(and(eq(broadcast.id, id), isNull(broadcast.heldAt), isNull(broadcast.endedAt)))
        .returning({ id: broadcast.id }),
    );
    swept.sent += done.length;
  }

  return async function sweep(): Promise<{ sent: number; failed: number }> {
    const swept = { sent: 0, failed: 0 };
    // Unfinished this long, held included, it is given up: who was told is forgotten from then, and nobody is told twice.
    // SAFETY: mutation check: removed this update -> "a message unfinished for 90 days is given up, never sent again" failed
    await inTx((tx) =>
      tx
        .update(broadcast)
        .set({ endedAt: now() })
        .where(
          and(
            isNull(broadcast.finishedAt),
            isNull(broadcast.endedAt),
            lte(broadcast.sendAt, daysBefore(now(), KEPT_DAYS)),
          ),
        ),
    );
    const due = await inTx((tx) =>
      tx
        .select({ id: broadcast.id })
        .from(broadcast)
        .where(
          and(
            isNull(broadcast.finishedAt),
            isNull(broadcast.endedAt),
            isNull(broadcast.heldAt),
            lte(broadcast.sendAt, now()),
          ),
        ),
    );
    for (const { id } of due)
      try {
        await send(id, swept);
      } catch (error) {
        swept.failed++;
        log.warn({ area: 'notifications', 'error.type': (error as Error).name }, 'message not sent');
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
        // Turned on again: from now, not from when it was turned off.
        const turnedOn = enabled && found?.enabled === false;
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
          .onConflictDoUpdate({
            target: rule.key,
            set: { enabled, wordingId, updatedAt: at, ...(turnedOn && { enabledAt: at }) },
          });
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: 'notification_rule.changed',
            subject: { type: 'notification_rule', id },
            after: { ruleKey: input.rule, ruleEnabled: enabled, ruleReworded: reworded },
          },
          tx,
        );
      });
    },
  };
}
