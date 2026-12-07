// A decision pack shared with a client by a secure link (AIV-P2-013): the client is an external hiring manager with no
// account, so the link's token is their only credential. Only its hash is stored. Pure rules, no I/O.

export const CLIENT_NAME_MAX = 120;
/** One share sends the pack to 1 to 10 people, each with their own link (AIV-P1-218). */
export const RECIPIENTS_MAX = 10;

/** Whether an address appears twice, ignoring case and surrounding spaces: each person gets one link per share. */
export const hasDuplicateEmail = (emails: readonly string[]) =>
  new Set(emails.map((e) => e.trim().toLowerCase())).size !== emails.length;

/**
 * The client's choice per candidate (AIV-P2-014): what they said, never a hiring decision (AGENTS.md 1.5). AIV-P1-269:
 * Simple mode's page offers Interview, Not now (`hold`) and Question, whose text is the feedback and is required;
 * `pass` is no longer offered there, and stored values still read.
 */
export const CLIENT_CHOICES = ['interview', 'hold', 'pass', 'question'] as const;
export type ClientChoice = (typeof CLIENT_CHOICES)[number];
export const FEEDBACK_MAX = 1000;

/** "Times that suit me" with an Interview choice (AIV-P1-282): up to three, as UTC ISO instants. */
export const JOIN_TIMES_MAX = 3;
export type TimeRange = { start: string; end: string };

/**
 * The client's choice for one candidate. With Interview, the hiring owner may say they will join it and when they are
 * free (AIV-P1-282); `willJoin` is false and `times` empty for any other choice.
 */
export type ClientResponse = {
  candidateId: string;
  choice: ClientChoice;
  feedback: string | null;
  willJoin: boolean;
  times: TimeRange[];
};

/**
 * The client read model: what the client page shows, stored at share time. Opaque to this module but for its members'
 * ids, which are who the client must choose for (AIV-P2-014).
 */
export type ClientView = Record<string, unknown> & { members: { candidateId: string }[] };

export type PackShare = {
  id: string;
  workspaceId: string;
  packId: string;
  /** SHA-256 of the token, hex. The token itself is never stored. */
  tokenHash: string;
  /** "CPO, Payments": the client as the recruiter names them. */
  clientName: string;
  clientEmail: string;
  view: ClientView;
  sharedBy: string;
  sharedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
  lastOpenedAt: Date | null;
  respondedAt: Date | null;
  /** The day the recruiter asked for an answer by (AIV-P1-268), YYYY-MM-DD in the workspace's calendar; null before. */
  answerBy: string | null;
  /** Whether to remind the client once, automatically, when the day passes with no answer. */
  remind: boolean;
  /** When the worker sent that reminder; null until it did. */
  reminderSentAt: Date | null;
};

export type ShareState = 'active' | 'expired' | 'revoked';

/** Revoked wins over expired: the recruiter's act is what the client is told about. */
export const shareState = (share: Pick<PackShare, 'expiresAt' | 'revokedAt'>, now: Date): ShareState =>
  share.revokedAt ? 'revoked' : now.getTime() >= share.expiresAt.getTime() ? 'expired' : 'active';

/** "Undo send" stays open this long after a send, and the emails wait as long before they leave (AIV-P1-268). */
// shortcut: 30 seconds is the ticket's owner-confirmable proposal; make it a workspace setting if pilots ask for longer.
export const UNDO_MS = 30_000;

/** Whether "Undo send" can still take the share back at `now`: not revoked, and within `UNDO_MS` of its send. */
export const undoable = (share: Pick<PackShare, 'sharedAt' | 'revokedAt'>, now: Date) =>
  share.revokedAt === null && now.getTime() - share.sharedAt.getTime() < UNDO_MS;

/** The calendar day of `at` in `timeZone`, as YYYY-MM-DD. */
export const calendarDate = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/**
 * Whether the link's one automatic reminder is due at `now` (AIV-P1-268): asked for, its answer-by day over in the
 * workspace's time zone, no answer yet, the link still active, and not reminded already.
 */
export const reminderDue = (
  share: Pick<PackShare, 'remind' | 'answerBy' | 'respondedAt' | 'revokedAt' | 'expiresAt' | 'reminderSentAt'>,
  now: Date,
  timeZone: string,
): boolean =>
  share.remind &&
  share.answerBy !== null &&
  share.respondedAt === null &&
  // SAFETY: one reminder per link, however often the sweep runs.
  share.reminderSentAt === null &&
  // SAFETY: a revoked or expired link is never chased.
  shareState(share, now) === 'active' &&
  calendarDate(now, timeZone) > share.answerBy;

/** `days` is the workspace's `clientShareLinkDays` setting, read when the link is made (AIV-P1-051). */
export const shareExpiry = (sharedAt: Date, days: number) => new Date(sharedAt.getTime() + days * 86_400_000);

// A Blob or SAS URL, a file on a file-sharing site, or an email address: none may reach the client (AGENTS.md 1.9). A
// sharing site needs a path after it, so "moved 40 teams to SharePoint" and a code or portfolio host pass.
const RAW_OR_EMAIL = [
  /\.blob\.core\.windows\.net/i,
  /[?&](sig|se|sv)=/i,
  /(?:^|[/.\s(])(?:drive\.google\.com|docs\.google\.com|dropbox\.com|1drv\.ms|onedrive\.live\.com|[\w-]+\.sharepoint\.com|we\.tl|wetransfer\.com)\/\S/i,
  /[^\s@"]+@[^\s@"]+\.[a-z]{2,}/i,
];

/** What may stand between two digits of one phone number; `holdsPhone` first makes every space and line break one space. */
const GAP = String.raw`[ ().\-/\u2010-\u2015]{0,3}`;
// +971 50 123 4567, + 971 …, 00971 …: an international prefix and 9 to 15 digits. "C++ 2011" is no prefix.
const PREFIXED = new RegExp(
  String.raw`(?:(?<![+\d])\+[\s(]{0,2}|(?<!\d|\d[ .,])00[\s-]?)[1-9](?:${GAP}\d){8,14}(?!\d)`,
);
// 971 50 123 4567: a Gulf country code with no prefix.
// shortcut: any other country's number written with no +, 00 or leading 0 passes, as it reads like any figure; add its
// code here when a pilot's candidates write theirs so.
const GULF = new RegExp(String.raw`(?<!\d|\d[.,])(?:971|966|965|968|973|974)(?:${GAP}\d){8,9}(?!\d)`);
// 050 123 4567, 04 123 4567: a local number, 9 to 11 digits from its leading 0.
const LOCAL = new RegExp(String.raw`(?<!\d|\d[.,])0[1-9](?:${GAP}\d){7,9}(?!\d)`);
// Digit runs that only look like one: ids and hashes, full dates, and figures grouped in threes ("AED 1 050 123 456").
const IDS = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b[0-9a-f]{16,}\b/gi;
const DATES = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}([./-])\d{1,2}\1(?:\d{4}|\d{2})\b/g;
const GROUPED = /(?<!\d)[1-9]\d{0,2}(?:\s\d{3})+(?!\s?\d)/g;

const holdsPhone = (value: string): boolean => {
  const text = value
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    // Arabic-Indic and Persian digits.
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf))
    .replace(IDS, '|');
  return PREFIXED.test(text) || GULF.test(text) || LOCAL.test(text.replace(DATES, '|').replace(GROUPED, '|'));
};

/**
 * Whether anything in the view carries a raw file link or a contact detail. The view has no such field by construction;
 * this is the second check before anything is shared or sent (AIV-P1-306). Each text is tested on its own, as written:
 * two fields side by side never make a number, and a number split over two lines still is one.
 */
export const carriesRawFileOrContact = (view: object): boolean => {
  let found = false;
  JSON.stringify(view, (_key, value: unknown) => {
    if (typeof value === 'string') found ||= holdsPhone(value) || RAW_OR_EMAIL.some((pattern) => pattern.test(value));
    return value;
  });
  return found;
};
