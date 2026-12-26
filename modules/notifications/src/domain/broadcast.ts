// An operator's hand-written message (AIV-P2-190, AIV-P2-191, ADR-028): who it is for, what it says and when it goes.
// Pure. The words are operator text: never in a log, telemetry or URL.
import { z } from 'zod';
import { NOTIFICATION_KINDS } from './inbox.ts';
import { daysBefore, KEPT_DAYS } from './inbox.ts';

export const AUDIENCE_ROLES = ['admin', 'recruiter', 'hiring_owner', 'candidate'] as const;
export type AudienceRole = (typeof AUDIENCE_ROLES)[number];
export const SCOPES = ['all', 'problem', 'chosen'] as const;
export type Scope = (typeof SCOPES)[number];

/** Where the button may lead: a fixed list, so a message can never send anyone to an address somebody typed. */
export const TARGETS = {
  notifications: '/app/notifications',
  help: '/app/help',
  desk: '/app',
  jobs: '/app/jobs',
  interviews: '/app/interviews',
  settings: '/app/settings',
} as const;
export type Target = keyof typeof TARGETS;
export const TARGET_KEYS = Object.keys(TARGETS) as [Target, ...Target[]];

export const TITLE_MAX = 60;
export const BODY_MAX = 160;
export const BUTTON_MAX = 30;

/** Above this many people a second operator must agree (ADR-029 point 8). */
export const SECOND_PERSON_OVER = 500;

// shortcut: candidates cannot be picked. Every account sees their news, so the 500 limit cannot be kept until a second
// operator can agree (AIV-P2-200, #1950) and candidate accounts are counted truly; then turn this on, count them in the
// fan-out's limit and check `rolesReached`, `candidateMessages` and the page's preview, which are built for it.
export const CANDIDATES_OPEN: boolean = false;

/** Fewer people than this and what they did would point at a person: no seen or pressed figure is shown. */
export const SMALL_AUDIENCE = 5;

/** The pages every one of these roles may open: a hiring owner has no Settings (the app's navigation). */
export const targetsFor = (roles: readonly AudienceRole[]): Target[] =>
  TARGET_KEYS.filter((target) => target !== 'settings' || !roles.includes('hiring_owner'));

export const composeSchema = z.strictObject({
  roles: z.array(z.enum(AUDIENCE_ROLES)).max(AUDIENCE_ROLES.length),
  scope: z.enum(SCOPES),
  problemId: z.uuid().nullable(),
  workspaceIds: z.array(z.uuid()).max(1000),
  /** Service news (it affects how they use Credalent). Anything else is news, which candidates never agreed to. */
  service: z.boolean(),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string().trim().min(1).max(TITLE_MAX),
  body: z.string().trim().min(1).max(BODY_MAX),
  button: z.string().trim().min(1).max(BUTTON_MAX),
  target: z.enum(TARGET_KEYS),
  /** Null: now. Otherwise a day and time in Gulf time (UTC+4, no summer time). */
  at: z.strictObject({ day: z.iso.date(), time: z.iso.time({ precision: -1 }) }).nullable(),
});
export type ComposeInput = z.infer<typeof composeSchema>;

export const sendTime = (at: ComposeInput['at'], now: Date): Date =>
  at ? new Date(`${at.day}T${at.time}:00+04:00`) : now;

export type Audience = Pick<ComposeInput, 'roles' | 'scope' | 'problemId' | 'workspaceIds' | 'service'>;

/**
 * The roles a message may reach. Candidates only with service news, and only with "all": they belong to no workspace.
 */
// SAFETY: mutation check: returned `audience.roles` unfiltered -> "reaches candidates only with service news to everyone" failed
export const rolesReached = (audience: Audience): AudienceRole[] =>
  audience.roles.filter((role) => role !== 'candidate' || (audience.service && audience.scope === 'all'));

export type BroadcastErrorCode =
  | 'no_audience'
  | 'needs_second_person'
  | 'candidates_unavailable'
  | 'bad_target'
  | 'past_time'
  | 'not_planned'
  | 'not_found'
  | 'email_off';

export class BroadcastError extends Error {
  readonly code: BroadcastErrorCode;
  constructor(code: BroadcastErrorCode) {
    super(code);
    this.name = 'BroadcastError';
    this.code = code;
  }
}

/** What a message may be addressed to and where its button may lead, before anyone is counted. */
export function assertAudience(roles: readonly AudienceRole[], target: Target): void {
  // SAFETY: mutation check: removed this refusal -> "refuses nobody, a past time, candidates ..." failed
  if (!CANDIDATES_OPEN && roles.includes('candidate')) throw new BroadcastError('candidates_unavailable');
  if (!targetsFor(roles).includes(target)) throw new BroadcastError('bad_target');
}

/** The one place that decides how big a send may be. */
// shortcut: a send over 500 people is refused until a second operator can agree to it (AIV-P2-200, #1950); replace the
// refusal with that approval, bound to the exact words and audience. Counted when it is confirmed, and again before the
// first delivery: one that has grown past it is held.
export function assertSendable(recipients: number): void {
  if (recipients === 0) throw new BroadcastError('no_audience');
  // SAFETY: mutation check: removed this refusal -> "refuses nobody and more than 500" failed
  if (recipients > SECOND_PERSON_OVER) throw new BroadcastError('needs_second_person');
}

export type BroadcastStatus = 'planned' | 'held' | 'sending' | 'sent' | 'ended' | 'gave_up';
export const statusOf = (
  b: { sendAt: Date; startedAt: Date | null; finishedAt: Date | null; endedAt: Date | null; heldAt: Date | null },
  now: Date,
): BroadcastStatus => {
  // The worker ends what it could not finish in the days a notification is kept.
  if (b.endedAt) return !b.finishedAt && b.sendAt <= daysBefore(b.endedAt, KEPT_DAYS) ? 'gave_up' : 'ended';
  if (b.finishedAt) return 'sent';
  if (b.heldAt) return 'held';
  return b.startedAt || b.sendAt <= now ? 'sending' : 'planned';
};

/** Still in front of people: going out, or an "act now" banner nobody has ended. */
export const isLive = (status: BroadcastStatus, kind: string) =>
  status === 'sending' || (status === 'sent' && kind === 'act_now');
