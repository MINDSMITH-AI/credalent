import type { Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { InboxNotification, NotificationFeed, NotificationTab } from '../contracts/index.ts';
import {
  leftOf,
  SUBJECTS,
  subjectsFor,
  type Notice,
  type NotificationKind,
  type NotificationSubject,
  type StillWaiting,
} from '../domain/inbox.ts';

export const PAGE_SIZE = 10;

export type NotificationRow = InboxNotification & {
  workspaceId: string;
  userId: string;
  groupKey: string;
  clearedAt: Date | null;
};

const tally = (keys: string[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());

/** The rows a member may read: theirs, about subjects their role reads, on no job or one they still see. */
type Scope = { workspaceId: string; userId: string; subjects: NotificationSubject[]; jobIds: readonly string[] };

export type NotificationStore = {
  /** Inserts, or adds to the member's open row of the same group. */
  add(row: NotificationRow): Promise<void>;
  /** Inserts only where the member has no open row of the group; whether it did. */
  addOnce(row: NotificationRow): Promise<boolean>;
  /** Whether the member ever had a row of this group (open, cleared or closed). */
  hasGroup(workspaceId: string, userId: string, groupKey: string): Promise<boolean>;
  /** The jobs of the member's rows not cleared. */
  jobIds(workspaceId: string, userId: string): Promise<string[]>;
  /** The member's open "needs you" and "act now" rows of these subjects, whatever their job. */
  openWaiting(workspaceId: string, userId: string, subjects: NotificationSubject[]): Promise<NotificationRow[]>;
  /** Closes each row only if it is still open and unchanged since it was read; how many it closed. */
  close(workspaceId: string, rows: NotificationRow[], at: Date): Promise<number>;
  /** Lowers a row's count, only if it is still open and unchanged since it was read. */
  setCount(workspaceId: string, row: NotificationRow, count: number): Promise<void>;
  page(
    scope: Scope,
    tab: NotificationTab,
    offset: number,
    limit: number,
  ): Promise<{ rows: NotificationRow[]; total: number }>;
  find(workspaceId: string, userId: string, id: string): Promise<NotificationRow | null>;
  markSeen(scope: Scope, at: Date, id?: string): Promise<void>;
  setCleared(workspaceId: string, id: string, at: Date | null): Promise<void>;
  /** Joins a cleared row into the group's newer open row and deletes it; false when there is none. */
  mergeIntoOpen(row: NotificationRow): Promise<boolean>;
  purge(workspaceId: string, before: Date): Promise<number>;
};

export type NewNotification = {
  userIds: readonly string[];
  subject: NotificationSubject;
  /** Overrides the subject's usual kind (an operator's "act now" message). */
  kind?: NotificationKind | undefined;
  groupKey: string;
  jobId?: string | null | undefined;
  candidateId?: string | null | undefined;
  refId?: string | null | undefined;
  at: Date;
};

/** How many rows it wrote. */
export async function addNotification(
  store: NotificationStore,
  workspaceId: string,
  input: NewNotification,
  { once = false } = {},
) {
  let written = 0;
  // Always in one order, so two events for the same people never wait on each other's rows in a circle.
  for (const userId of [...new Set(input.userIds)].toSorted()) {
    const row: NotificationRow = {
      id: uuidv7(),
      workspaceId,
      userId,
      kind: input.kind ?? SUBJECTS[input.subject].kind,
      subject: input.subject,
      groupKey: input.groupKey,
      count: 1,
      jobId: input.jobId ?? null,
      candidateId: input.candidateId ?? null,
      refId: input.refId ?? null,
      createdAt: input.at,
      updatedAt: input.at,
      seenAt: null,
      clearedAt: null,
      closedAt: null,
    };
    if (!once) await store.add(row);
    else if (!(await store.addOnce(row))) continue;
    written++;
  }
  return written;
}

/** Who may be told, as the system reads it in the workspace's transaction. */
export type RecipientReads = {
  recruiters(tx: Tx, workspaceId: string): Promise<string[]>;
  canSee(
    tx: Tx,
    workspaceId: string,
    userId: string,
    job: { jobId: string; clientId: string | null },
  ): Promise<boolean>;
  job(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ clientId: string | null; hiringOwnerUserId: string | null } | null>;
};

/** The notice's recipients by today's role and job grant; none when the job is gone. */
export async function recipientsOf(reads: RecipientReads, tx: Tx, workspaceId: string, notice: Notice) {
  const job = await reads.job(tx, workspaceId, notice.jobId);
  if (!job) return [];
  const { to } = notice;
  if (to.type === 'recruiters' || to.type === 'recruiter') {
    const all = await reads.recruiters(tx, workspaceId);
    return to.type === 'recruiter' && all.includes(to.userId) ? [to.userId] : all;
  }
  const userId = to.type === 'member' ? to.userId : job.hiringOwnerUserId;
  const resource = { jobId: notice.jobId, clientId: job.clientId };
  return userId && (await reads.canSee(tx, workspaceId, userId, resource)) ? [userId] : [];
}

/** The module contracts My desk reads, as far as closing needs them (`features/desk/services/loadDesk.ts`). */
export type WaitingReads = {
  evidence: {
    listOpenRequestsForJobs(
      ctx: WorkspaceContext,
      jobIds: readonly string[],
    ): Promise<Map<string, { status: string }[]>>;
    listUndeliveredRequests(ctx: WorkspaceContext): Promise<{ jobId: string }[]>;
  };
  jobs: {
    jobsFor(
      ctx: WorkspaceContext,
      action: 'job.view',
      jobIds: readonly string[],
    ): Promise<ReadonlyMap<string, unknown>>;
    listRubricApprovals(
      ctx: WorkspaceContext,
    ): Promise<{ jobId: string; status: string; hiringOwnerUserId: string | null }[]>;
  };
  interviews: {
    listInterviews(
      ctx: WorkspaceContext,
      filter: 'ongoing',
    ): Promise<{ id: string; jobId: string; interviewerUserId: string; status: string }[]>;
    listTimeOffers(ctx: WorkspaceContext): Promise<{ interviewId: string; state: string }[]>;
  };
};

type Ports = WaitingReads & {
  storeFor(tx: Tx): NotificationStore;
  authorize(ctx: WorkspaceContext, action: 'member.self'): Promise<void>;
  now(): Date;
};

const onSeen = (rows: NotificationRow[], jobIds: readonly string[]) =>
  rows.filter((r) => !r.jobId || jobIds.includes(r.jobId));

export function notificationFeed(ports: Ports): NotificationFeed {
  /** The job grant is checked again on every read (AGENTS.md 1.3): of these jobs, the ones the member still sees. */
  async function seeing(ctx: WorkspaceContext, ids: (string | null)[]): Promise<string[]> {
    const jobIds = [...new Set(ids.flatMap((id) => id ?? []))];
    // SAFETY: mutation check: returned `jobIds` unfiltered -> "Huda has nothing about another job ..." failed
    return jobIds.length ? [...(await ports.jobs.jobsFor(ctx, 'job.view', jobIds)).keys()] : [];
  }

  async function scopeOf(ctx: WorkspaceContext): Promise<Scope> {
    await ports.authorize(ctx, 'member.self');
    const ids = await ports.storeFor(ctx.tx).jobIds(ctx.workspaceId, ctx.userId);
    return {
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      subjects: subjectsFor(ctx.role),
      jobIds: await seeing(ctx, ids),
    };
  }

  const openWaiting = (ctx: WorkspaceContext) =>
    ports.storeFor(ctx.tx).openWaiting(ctx.workspaceId, ctx.userId, subjectsFor(ctx.role));
  /** What still waits, asked only of the subjects the member has open rows for. */
  async function stillWaiting(ctx: WorkspaceContext, rows: NotificationRow[]): Promise<StillWaiting> {
    const has = (subject: NotificationSubject) => rows.some((r) => r.subject === subject);
    const waiting: StillWaiting = {};
    // A suspended workspace refuses some of these reads (they are a write's action); its rows just stay open.
    if (ctx.status !== 'active') return waiting;
    if (has('proof_answered')) {
      const jobIds = [...new Set(rows.flatMap((r) => (r.subject === 'proof_answered' && r.jobId) || []))];
      const open = await ports.evidence.listOpenRequestsForJobs(ctx, jobIds);
      waiting.proof_answered = tally(
        [...open].flatMap(([jobId, all]) => all.filter((r) => r.status === 'answered').map(() => jobId)),
      );
    }
    if (has('guide_to_approve'))
      waiting.guide_to_approve = tally(
        (await ports.jobs.listRubricApprovals(ctx))
          .filter((a) => a.status === 'awaiting_approval' && a.hiringOwnerUserId === ctx.userId)
          .map((a) => a.jobId),
      );
    if (has('scorecard_due') || has('email_not_delivered')) {
      const ongoing = await ports.interviews.listInterviews(ctx, 'ongoing');
      if (has('scorecard_due'))
        waiting.scorecard_due = tally(
          ongoing
            .filter((i) => i.interviewerUserId === ctx.userId)
            .filter((i) => i.status === 'scorecard_due' || i.status === 'in_progress')
            .map((i) => i.id),
        );
      if (has('email_not_delivered')) {
        const bounced = new Set(
          (await ports.interviews.listTimeOffers(ctx))
            .filter((o) => o.state === 'undelivered')
            .map((o) => o.interviewId),
        );
        waiting.email_not_delivered = tally([
          ...(await ports.evidence.listUndeliveredRequests(ctx)).map((r) => r.jobId),
          ...ongoing.filter((i) => bounced.has(i.id)).map((i) => i.jobId),
        ]);
      }
    }
    return waiting;
  }

  /**
   * Closes what was done elsewhere and lowers a count that says more than still waits, so the list and the number never
   * show finished work as waiting. How many it closed: a row something new reached meanwhile stays open.
   */
  async function settle(ctx: WorkspaceContext, rows: NotificationRow[]): Promise<number> {
    const store = ports.storeFor(ctx.tx);
    const waiting = await stillWaiting(ctx, rows);
    const done: NotificationRow[] = [];
    for (const row of rows) {
      const left = leftOf(row, waiting);
      if (left === 0) done.push(row);
      else if (left !== null && left < row.count) await store.setCount(ctx.workspaceId, row, left);
    }
    return done.length ? store.close(ctx.workspaceId, done, ports.now()) : 0;
  }

  /** The member's own row, still visible to them; any other id is refused alike, so nothing says it exists. */
  async function own(ctx: WorkspaceContext, id: string) {
    await ports.authorize(ctx, 'member.self');
    const store = ports.storeFor(ctx.tx);
    const subjects = subjectsFor(ctx.role);
    const row = z.uuid().safeParse(id).success ? await store.find(ctx.workspaceId, ctx.userId, id) : null;
    const jobIds = row ? await seeing(ctx, [row.jobId]) : [];
    if (!row || !subjects.includes(row.subject) || (row.jobId && !jobIds.length)) throw new ForbiddenError();
    return { scope: { workspaceId: ctx.workspaceId, userId: ctx.userId, subjects, jobIds }, store, row };
  }

  return {
    async list(ctx, { tab = 'all', page = 1 } = {}) {
      const scope = await scopeOf(ctx);
      const store = ports.storeFor(ctx.tx);
      await settle(ctx, onSeen(await openWaiting(ctx), scope.jobIds));
      const offset = (Math.max(1, Math.trunc(page) || 1) - 1) * PAGE_SIZE;
      const found = await store.page(scope, tab, offset, PAGE_SIZE);
      return {
        total: found.total,
        rows: found.rows.map(
          ({ workspaceId: _w, userId: _u, groupKey: _g, clearedAt: _c, ...row }): InboxNotification => row,
        ),
      };
    },
    // Polled: only the open rows that wait are read, and only their jobs' grants.
    async count(ctx) {
      await ports.authorize(ctx, 'member.self');
      const rows = await openWaiting(ctx);
      const jobIds = await seeing(
        ctx,
        rows.map((r) => r.jobId),
      );
      const visible = onSeen(rows, jobIds);
      return visible.length - (await settle(ctx, visible));
    },
    async markSeen(ctx, id) {
      const { scope, store } = await own(ctx, id);
      await store.markSeen(scope, ports.now(), id);
    },
    async markAllSeen(ctx) {
      await ports.storeFor(ctx.tx).markSeen(await scopeOf(ctx), ports.now());
    },
    async clear(ctx, id) {
      const { store, row } = await own(ctx, id);
      if (!row.clearedAt) await store.setCleared(ctx.workspaceId, id, ports.now());
    },
    async undoClear(ctx, id) {
      const { store, row } = await own(ctx, id);
      if (!row.clearedAt) return;
      // Its group may have a newer open row by now: one open row per group, so the two become one.
      if (row.closedAt || !(await store.mergeIntoOpen(row))) await store.setCleared(ctx.workspaceId, id, null);
    },
  };
}
