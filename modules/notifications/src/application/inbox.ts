import type { Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { InboxNotification, NotificationFeed, NotificationTab } from '../contracts/index.ts';
import { CHOICE_OF, type Choices } from '../domain/choices.ts';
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
  emailedAt: Date | null;
  ownEmailAt: Date | null;
  tellingId: string;
  pressedAt: Date | null;
  wordingId: string | null;
};

const tally = (keys: string[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());

/** The rows a member may read: theirs, about subjects their role reads, on no job or one they still see. */
type Scope = { workspaceId: string; userId: string; subjects: NotificationSubject[]; jobIds: readonly string[] };

export type NotificationStore = {
  /** Inserts, or adds to the member's open row of the same group. */
  add(row: NotificationRow): Promise<void>;
  /** Whether the automatic rule for this subject is on, and its operator's wording (AIV-P2-192). */
  rule(subject: NotificationSubject): Promise<{ enabled: boolean; wordingId: string | null }>;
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
  /** Marks the rows seen, or one of them; `pressed` also records that its button was used. */
  markSeen(scope: Scope, at: Date, id?: string, pressed?: boolean): Promise<void>;
  /** The newest unread "act now" message from Credalent, for the banner. */
  banner(workspaceId: string, userId: string): Promise<NotificationRow | null>;
  /** The rows with the words an operator wrote for them: a message, or a rule's new wording. */
  words(rows: NotificationRow[]): Promise<(NotificationRow & Pick<InboxNotification, 'words' | 'message'>)[]>;
  setCleared(workspaceId: string, id: string, at: Date | null): Promise<void>;
  /** Joins a cleared row into the group's newer open row and deletes it; false when there is none. */
  mergeIntoOpen(row: NotificationRow): Promise<boolean>;
  purge(workspaceId: string, before: Date): Promise<number>;
  readChoices(workspaceId: string, userId: string): Promise<Choices>;
  saveChoices(workspaceId: string, userId: string, choices: Choices, at: Date): Promise<void>;
  /** Marks these rows of the member as told by the "needs you" email. */
  markEmailed(workspaceId: string, userId: string, ids: string[], at: Date): Promise<void>;
  /** Records that the subject's own email was queued for the member's open row about `refId`. */
  markOwnEmail(
    workspaceId: string,
    userId: string,
    subject: NotificationSubject,
    refId: string,
    at: Date,
  ): Promise<void>;
  /** Members with a waiting row, unseen and not emailed, changed since `since`. */
  unsentMembers(workspaceId: string, since: Date): Promise<string[]>;
  /** Whether a "needs you" row of the member was told by email since `since`. */
  emailedSince(workspaceId: string, userId: string, since: Date): Promise<boolean>;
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
  /** The members whose own email about this is already queued (AIV-P2-182). */
  ownEmailed?: ReadonlySet<string> | undefined;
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
  // A rule turned off stores nothing new; what is already there stays.
  const { enabled, wordingId } = await store.rule(input.subject);
  // SAFETY: mutation check: removed this return -> "turned off, a rule stores nothing new ..." failed
  if (!enabled) return written;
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
      emailedAt: null,
      ownEmailAt: input.ownEmailed?.has(userId) ? input.at : null,
      tellingId: uuidv7(),
      pressedAt: null,
      wordingId,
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
  const resource = { jobId: notice.jobId, clientId: job.clientId };
  if (to.type === 'recruiters' || to.type === 'recruiter') {
    // Only who sees the job: a recruiter in a group is told nothing of a job outside it (ADR-029 point 11).
    // shortcut: one access read per admin and recruiter per event; read every reach at once when a workspace has
    // dozens of recruiters.
    const seeing: string[] = [];
    for (const userId of await reads.recruiters(tx, workspaceId))
      if (await reads.canSee(tx, workspaceId, userId, resource)) seeing.push(userId);
    return to.type === 'recruiter' && seeing.includes(to.userId) ? [to.userId] : seeing;
  }
  const userId = to.type === 'member' ? to.userId : job.hiringOwnerUserId;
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

/** A row as the member's screens get it: without what only the store needs. */
const shownRow = ({
  workspaceId: _w,
  userId: _u,
  groupKey: _g,
  clearedAt: _c,
  emailedAt: _e,
  ownEmailAt: _o,
  tellingId: _t,
  pressedAt: _p,
  wordingId: _i,
  ...row
}: NotificationRow): InboxNotification => row;

const onSeen = (rows: NotificationRow[], jobIds: readonly string[]) =>
  rows.filter((r) => !r.jobId || jobIds.includes(r.jobId));

/** The feed, and for the email sweep (AIV-P2-183) what still waits unseen and was never emailed. */
export function notificationFeed(
  ports: Ports,
): NotificationFeed & { unsent(ctx: WorkspaceContext): Promise<NotificationRow[]> } {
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
      subjects: await shown(ctx),
      jobIds: await seeing(ctx, ids),
    };
  }

  /** What the member's role reads, without the subjects they turned off in the app (AIV-P2-182). */
  async function shown(ctx: WorkspaceContext): Promise<NotificationSubject[]> {
    const { appOff } = await ports.storeFor(ctx.tx).readChoices(ctx.workspaceId, ctx.userId);
    return subjectsFor(ctx.role).filter((s) => !appOff.includes(CHOICE_OF[s]));
  }

  const openRows = (ctx: WorkspaceContext) =>
    ports.storeFor(ctx.tx).openWaiting(ctx.workspaceId, ctx.userId, subjectsFor(ctx.role));
  /** The open rows of the subjects shown in the app; the choices are read only when a row is open (the bell polls). */
  async function openWaiting(ctx: WorkspaceContext) {
    const rows = await openRows(ctx);
    if (!rows.length) return rows;
    const subjects = await shown(ctx);
    // An operator's "act now" comes through whatever is turned off (ADR-028).
    return rows.filter(
      (r) => subjects.includes(r.subject) || (r.subject === 'operator_message' && r.kind === 'act_now'),
    );
  }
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

  const onSeeing = async (ctx: WorkspaceContext, rows: NotificationRow[]) =>
    onSeen(
      rows,
      await seeing(
        ctx,
        rows.map((r) => r.jobId),
      ),
    );

  return {
    async list(ctx, { tab = 'all', page = 1 } = {}) {
      const scope = await scopeOf(ctx);
      const store = ports.storeFor(ctx.tx);
      await settle(ctx, onSeen(await openWaiting(ctx), scope.jobIds));
      const offset = (Math.max(1, Math.trunc(page) || 1) - 1) * PAGE_SIZE;
      const found = await store.page(scope, tab, offset, PAGE_SIZE);
      return { total: found.total, rows: (await store.words(found.rows)).map(shownRow) };
    },
    async banner(ctx) {
      await ports.authorize(ctx, 'member.self');
      const store = ports.storeFor(ctx.tx);
      const row = await store.banner(ctx.workspaceId, ctx.userId);
      return row ? ((await store.words([row])).map(shownRow)[0] ?? null) : null;
    },
    // Polled: only the open rows that wait are read, and only their jobs' grants.
    async count(ctx) {
      await ports.authorize(ctx, 'member.self');
      const rows = await openWaiting(ctx);
      const visible = await onSeeing(ctx, rows);
      return visible.length - (await settle(ctx, visible));
    },
    async unsent(ctx) {
      await ports.authorize(ctx, 'member.self');
      // By role and job grant only: turning a subject off in the app is no choice about its email.
      // Work done elsewhere is closed first, so nothing finished is emailed.
      await settle(ctx, await onSeeing(ctx, await openRows(ctx)));
      // SAFETY: mutation check: returned the rows without `onSeeing` -> "a member whose job grant was removed ..." failed
      return (await onSeeing(ctx, await openRows(ctx))).filter(
        (r) => !r.seenAt && (!r.emailedAt || r.emailedAt < r.updatedAt),
      );
    },
    async choices(ctx) {
      await ports.authorize(ctx, 'member.self');
      return ports.storeFor(ctx.tx).readChoices(ctx.workspaceId, ctx.userId);
    },
    async saveChoices(ctx, choices) {
      await ports.authorize(ctx, 'member.self');
      await ports.storeFor(ctx.tx).saveChoices(ctx.workspaceId, ctx.userId, choices, ports.now());
    },
    async markSeen(ctx, id, { dismissed = false } = {}) {
      const { scope, store } = await own(ctx, id);
      await store.markSeen(scope, ports.now(), id, !dismissed);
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
