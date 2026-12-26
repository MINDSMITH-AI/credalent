// An operator's hand-written message (AIV-P2-190, AIV-P2-191, ADR-028): who it is for, what it says and when it goes.
// Pure. The words are operator text: never in a log, telemetry or URL.
import { z } from 'zod';
import { NOTIFICATION_KINDS } from './inbox.ts';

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

export const TITLE_MAX = 80;
export const BODY_MAX = 160;
export const BUTTON_MAX = 30;

/** Above this many people a second operator must agree (ADR-029 point 8). */
export const SECOND_PERSON_OVER = 500;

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
  'no_audience' | 'needs_second_person' | 'past_time' | 'not_planned' | 'not_found' | 'email_off';

export class BroadcastError extends Error {
  readonly code: BroadcastErrorCode;
  constructor(code: BroadcastErrorCode) {
    super(code);
    this.name = 'BroadcastError';
    this.code = code;
  }
}

/** The one place that decides how big a send may be. */
// shortcut: a send over 500 people is refused until a second operator can agree to it (AIV-P2-200, #1950); replace the
// refusal with that approval, bound to the exact words and audience. Counted when it is confirmed, not when it goes.
export function assertSendable(recipients: number): void {
  if (recipients === 0) throw new BroadcastError('no_audience');
  // SAFETY: mutation check: removed this refusal -> "refuses nobody and more than 500" failed
  if (recipients > SECOND_PERSON_OVER) throw new BroadcastError('needs_second_person');
}

export type BroadcastStatus = 'planned' | 'sending' | 'sent' | 'ended';
export const statusOf = (
  b: { sendAt: Date; startedAt: Date | null; finishedAt: Date | null; endedAt: Date | null },
  now: Date,
): BroadcastStatus =>
  b.endedAt ? 'ended' : b.finishedAt ? 'sent' : b.startedAt || b.sendAt <= now ? 'sending' : 'planned';

/** Still in front of people: going out, or an "act now" banner nobody has ended. */
export const isLive = (status: BroadcastStatus, kind: string) =>
  status === 'sending' || (status === 'sent' && kind === 'act_now');
