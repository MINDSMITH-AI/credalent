// The operator bell's rules (AIV-P2-230, AIV-P2-231, ADR-028): which role is told what, what needs somebody and what is
// news, and when an item is emailed. The bell and the worker's emails both ask these, so there is one copy. Pure.
import { needsSecondPerson, operatorMay, OPERATOR_ACTIONS, OPERATOR_ROLES } from './permissions.ts';
import type { OperatorAction, OperatorRole } from './permissions.ts';

/** What needs an operator: counted in the bell's number. */
export const NEEDS_KINDS = ['approval', 'second_ok', 'support', 'listing', 'skills'] as const;
export type NeedsKind = (typeof NEEDS_KINDS)[number];

/** What is good to know: listed, never counted. */
export const NEWS_KINDS = [
  'subscription',
  'plus',
  'trial',
  'master_data',
  'evaluation',
  'team',
  'support_access',
] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

/** The operator action that lets a role see each kind; `second_ok` asks for each request's own action instead. */
const NEEDED: Record<Exclude<NeedsKind, 'second_ok'> | NewsKind, OperatorAction> = {
  approval: 'workspaces.approve',
  support: 'support.answer',
  listing: 'listings.moderate',
  skills: 'master_data.edit',
  subscription: 'plans.manage',
  plus: 'plans.manage',
  trial: 'trial.extend',
  master_data: 'master_data.view',
  evaluation: 'quality.view',
  team: 'team.manage',
  support_access: 'workspace.look_inside',
};
/** Hidden while the billing screens are (the pilot, ADR-023 point 1). */
const BILLING: readonly NewsKind[] = ['subscription', 'plus', 'trial'];

/** Actions some role may do only with a second person's OK: a role that may do none of them agrees to nothing. */
const GUARDED = OPERATOR_ACTIONS.filter((action) => OPERATOR_ROLES.some((role) => needsSecondPerson(role, action)));

/** The kinds a role is told of; nothing else is read for it. */
export const needsKindsFor = (role: OperatorRole): NeedsKind[] =>
  NEEDS_KINDS.filter((kind) =>
    kind === 'second_ok' ? GUARDED.some((action) => operatorMay(role, action)) : operatorMay(role, NEEDED[kind]),
  );
export const newsKindsFor = (role: OperatorRole, billing: boolean): NewsKind[] =>
  NEWS_KINDS.filter((kind) => operatorMay(role, NEEDED[kind]) && (billing || !BILLING.includes(kind)));

/** Who is asking. `userId` is null for a configured Owner who has never signed in: they only ever get email. */
export type Viewer = { userId: string | null; role: OperatorRole };

/** A workspace as the bell reads it: its platform facts, never a member. */
export type BellWorkspace = {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  /** A Gulf calendar day; null without a trial. */
  trialEndsOn: string | null;
};
/** An open support request as the index holds it: ids and times, nothing anyone typed. */
export type BellSupport = {
  requestId: string;
  workspaceId: string | null;
  /** Nobody has started on it. */
  fresh: boolean;
  assigneeUserId: string | null;
  createdAt: Date;
  dueAt: Date;
  firstAnsweredAt: Date | null;
  /** When its first answer came near its due time (60 support minutes, the support clock's). */
  nearDueAt: Date;
};
export type BellListing = { workspaceId: string; postedAt: Date };
export type BellRequest = {
  id: string;
  action: OperatorAction;
  askedBy: string;
  askedAt: Date;
  /** The rights what it applies needs beyond its action (AIV-P2-226: an "act now" message, one to chosen workspaces). */
  alsoNeeds?: readonly OperatorAction[];
};
/** A platform audit entry without its note. */
export type BellEntry = {
  action: string;
  occurredAt: Date;
  actorId: string;
  subject: { type: string; id: string } | null;
  before: Readonly<Record<string, unknown>> | null;
  after: Readonly<Record<string, unknown>> | null;
};

export type NeedsItem = {
  kind: NeedsKind;
  /** The workspace, the request or the support request: the cause of its one email. Never shown. */
  id: string;
  /** Since when it waits. */
  at: Date;
  workspaceId: string | null;
  /** How many a grouped item stands for. */
  count: number;
  /** An item an operator is emailed about by itself (AIV-P2-231): since when. Null: only the 09:00 summary counts it. */
  urgentAt: Date | null;
};

export const approvalItems = (workspaces: readonly BellWorkspace[]): NeedsItem[] =>
  workspaces
    .filter((w) => w.status === 'pending_approval')
    .map(({ id, createdAt }) => ({
      kind: 'approval',
      id,
      at: createdAt,
      workspaceId: id,
      count: 1,
      urgentAt: createdAt,
    }));

/** The requests this person may agree to: never their own (ADR-029 point 8), only for an action their role may do. */
export const secondOkItems = (requests: readonly BellRequest[], { userId, role }: Viewer): NeedsItem[] =>
  requests
    .filter(
      (r) =>
        r.askedBy !== userId &&
        operatorMay(role, r.action) &&
        (r.alsoNeeds ?? []).every((right) => operatorMay(role, right)),
    )
    .map(({ id, askedAt }) => ({
      kind: 'second_ok',
      id,
      at: askedAt,
      workspaceId: null,
      count: 1,
      urgentAt: askedAt,
    }));

/** New with nobody on it, mine, or past its due time with no first answer: one item even if several are true. */
export const needsMe = (r: BellSupport, userId: string | null, now: Date): boolean =>
  (r.fresh && !r.assigneeUserId) ||
  (r.assigneeUserId !== null && r.assigneeUserId === userId) ||
  (!r.firstAnsweredAt && r.dueAt < now);

const nearDue = (r: BellSupport, now: Date) => !r.firstAnsweredAt && r.nearDueAt <= now;

/** `orNearDue`: also a request near its due time whoever has it, which the emails tell everyone who answers support. */
export const supportItems = (
  requests: readonly BellSupport[],
  { userId }: Viewer,
  now: Date,
  orNearDue = false,
): NeedsItem[] =>
  requests
    .filter((r) => needsMe(r, userId, now) || (orNearDue && nearDue(r, now)))
    .map((r) => ({
      kind: 'support',
      id: r.requestId,
      at: r.createdAt,
      workspaceId: r.workspaceId,
      count: 1,
      urgentAt: nearDue(r, now) ? r.nearDueAt : null,
    }));

export const listingItems = (listings: readonly BellListing[]): NeedsItem[] =>
  listings.map(({ workspaceId, postedAt }) => ({
    kind: 'listing',
    id: workspaceId,
    at: postedAt,
    workspaceId,
    count: 1,
    urgentAt: null,
  }));

/** One grouped item, however many skills wait. */
export const skillItems = ({ count, oldest }: { count: number; oldest: Date | null }): NeedsItem[] =>
  count && oldest ? [{ kind: 'skills', id: 'skills', at: oldest, workspaceId: null, count, urgentAt: null }] : [];

export type NewsWhat =
  | 'subscription_started'
  | 'subscription_changed'
  | 'subscription_ended'
  | 'plus_given'
  | 'trial_ending'
  | 'trial_ended'
  | 'published'
  | 'evaluated'
  | 'joined'
  | 'role_changed'
  | 'removed'
  | 'access_approved'
  | 'access_refused'
  | 'access_ended';
export type NewsItem = { kind: NewsKind; what: NewsWhat; at: Date; workspaceId: string | null };

const DAY = 86_400_000;
/** Good to know reaches this far back. */
export const NEWS_DAYS = 30;
/** A trial is told of this many days before its last day. */
export const TRIAL_SOON_DAYS = 7;
export const newsSince = (now: Date) => new Date(now.getTime() - NEWS_DAYS * DAY);

const ENTRIES: Readonly<Record<string, readonly [NewsKind, NewsWhat]>> = {
  'subscription.created': ['subscription', 'subscription_started'],
  'workspace.plan_changed': ['subscription', 'subscription_changed'],
  'subscription.ended': ['subscription', 'subscription_ended'],
  'subscription.complimentary_granted': ['plus', 'plus_given'],
  'catalogue.published': ['master_data', 'published'],
  'operator.invitation_accepted': ['team', 'joined'],
  'operator.added': ['team', 'joined'],
  'operator.changed': ['team', 'role_changed'],
  'operator.removed': ['team', 'removed'],
  'support_access.approved': ['support_access', 'access_approved'],
  'support_access.refused': ['support_access', 'access_refused'],
  'support_access.ended': ['support_access', 'access_ended'],
};
/** The audit actions behind these kinds; none for a kind that is not read from the audit log. */
export const newsActions = (kinds: readonly NewsKind[]): string[] =>
  Object.entries(ENTRIES).flatMap(([action, [kind]]) => (kinds.includes(kind) ? [action] : []));

/** Accepting an invitation writes `operator.added` too, in the same transaction: one person joined, so one item. */
const ONE_JOIN_MS = 10_000;

/** News from the audit log, newest first: never what this person did, never a change that is not a change of role. */
export function entryItems(entries: readonly BellEntry[], kinds: readonly NewsKind[], { userId }: Viewer): NewsItem[] {
  const accepted = entries
    .filter((e) => e.action === 'operator.invitation_accepted')
    .map((e) => e.occurredAt.getTime());
  return entries.flatMap((entry) => {
    const { action, actorId, occurredAt, subject, before, after } = entry;
    const [kind, what] = ENTRIES[action] ?? [];
    if (!kind || !what || !kinds.includes(kind) || actorId === userId) return [];
    if (action === 'operator.changed' && before?.['operatorRole'] === after?.['operatorRole']) return [];
    if (action === 'operator.added' && accepted.some((at) => Math.abs(at - occurredAt.getTime()) < ONE_JOIN_MS))
      return [];
    const named = after?.['workspaceId'];
    const workspaceId = subject?.type === 'workspace' ? subject.id : typeof named === 'string' ? named : null;
    return [{ kind, what, at: occurredAt, workspaceId }];
  });
}

/** Trials that ended in the last 30 days or end within 7, each new from the day it entered that window. */
export const trialItems = (workspaces: readonly BellWorkspace[], now: Date): NewsItem[] =>
  workspaces.flatMap(({ id, status, trialEndsOn }): NewsItem[] => {
    if (status !== 'active' || !trialEndsOn) return [];
    // The trial works through its last Gulf day and is over at the next Gulf midnight.
    const lastDayStarts = Date.parse(`${trialEndsOn}T00:00:00+04:00`);
    const over = new Date(lastDayStarts + DAY);
    const soon = new Date(lastDayStarts - TRIAL_SOON_DAYS * DAY);
    if (over <= now)
      return over >= newsSince(now) ? [{ kind: 'trial', what: 'trial_ended', at: over, workspaceId: id }] : [];
    return soon <= now ? [{ kind: 'trial', what: 'trial_ending', at: soon, workspaceId: id }] : [];
  });

/** A run finishing is nobody's action, so the person who asked for it is told too. */
export const evaluationItems = (runs: readonly { finishedAt: Date | null }[], now: Date): NewsItem[] =>
  runs.flatMap(({ finishedAt }) =>
    finishedAt && finishedAt >= newsSince(now)
      ? [{ kind: 'evaluation', what: 'evaluated', at: finishedAt, workspaceId: null }]
      : [],
  );

// Emails (AIV-P2-231). The 30 minutes, 09:00 and Monday to Friday are defaults the owner can change.

/** How long an urgent item waits for somebody to open the bell or handle it. */
export const WAIT_MS = 30 * 60_000;
/**
 * An item older than this is not emailed by itself: the first sweep after the owner turns this on is not a flood.
 * shortcut: an approval or second OK that old is in the bell only, count it in the summary if one is ever missed.
 */
export const EMAIL_WITHIN_MS = 7 * DAY;

type Urgent = Pick<NeedsItem, 'urgentAt'>;
/** Whether the item has, or will have, an email of its own: urgent, and the person has not opened the bell since. */
export const ownEmail = ({ urgentAt }: Urgent, seenAt: Date | null, now: Date): boolean =>
  urgentAt !== null && now.getTime() - urgentAt.getTime() < EMAIL_WITHIN_MS && (seenAt === null || seenAt < urgentAt);
/** Whether that email goes now: the item has been open for 30 minutes. */
export const emailNow = (item: Urgent, seenAt: Date | null, now: Date): boolean =>
  ownEmail(item, seenAt, now) && now.getTime() - (item.urgentAt?.getTime() ?? 0) >= WAIT_MS;

/** The Gulf wall clock: Asia/Dubai is UTC+4 all year, so a fixed offset is exact. */
const GULF_OFFSET = 4 * 3_600_000;
/**
 * 09:00 to 09:15: a worker that restarts at 09:00 still sends, and nothing that comes up later in the day does.
 * shortcut: a worker down for all of it sends no summary that day, keep the last day sent when that matters.
 */
const SUMMARY_FROM = 9 * 60;
const SUMMARY_MINUTES = 15;

/** The Gulf day (`2027-01-04`) whose summary is due now; null outside Monday to Friday, 09:00 to 09:15. */
export function summaryDay(now: Date): string | null {
  const local = new Date(now.getTime() + GULF_OFFSET);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (local.getUTCDay() % 6 === 0 || minutes < SUMMARY_FROM || minutes >= SUMMARY_FROM + SUMMARY_MINUTES) return null;
  return local.toISOString().slice(0, 10);
}
