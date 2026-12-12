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
 * ids, which are who the client must choose for (AIV-P2-014), and the ones the recruiter recommends (AIV-P1-471),
 * audited with the share.
 */
export type ClientView = Record<string, unknown> & {
  members: { candidateId: string }[];
  recommended?: string[] | undefined;
};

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
// sharing site needs a path after it, so "moved 40 teams to dropbox.com" and a code or portfolio host pass.
// shortcut: the sites people most often send a CV through; box.com, iCloud, Mega and link shorteners pass. Add one when a
// pilot pack quotes it.
const RAW_OR_EMAIL = [
  /\.blob\.core\.windows\.net/i,
  /[?&](sig|se|sv)=/i,
  /(?<![\w-])(?:(?:drive|docs)\.google\.com|dropbox\.com|1drv\.ms|onedrive\.live\.com|[\w-]+\.sharepoint\.com|we\.tl|wetransfer\.com)(?::\d+)?\/\S/i,
  // Starts only at the start of a run, so a long run with no @ is scanned once, not from every position.
  /(?<![^\s@"])[^\s@"]+@[^\s@"]+\.[a-z]{2,}/i,
];

// The hyphen is escaped: inside the longer classes below it would otherwise make a range.
const DASH = String.raw`\-\u2010-\u2015\u2212`;
// What may join two digits of one phone number: spaces, dots, dashes and brackets, or a slash before a longer group
// (050/1234567). A slash before a day, a month or a year never does, so a date with slashes is no number.
const JOIN = String.raw`(?:[ ().${DASH}]{0,3}|\/(?=\d{3})(?!(?:19|20)\d\d(?!\d)))`;
// +971 50 123 4567, + 971 …: 9 to 15 digits; "C++ 2011" is no prefix. Or a bare Gulf code: 971 50 123 4567.
const INTERNATIONAL = new RegExp(
  String.raw`(?<![+\d])\+[ (]{0,2}[1-9](?:${JOIN}\d){8,14}(?!\d)|(?<!\d|\d[.,])(?:971|966|965|968|973|974)(?:${JOIN}\d){8,10}(?!\d)`,
);
// 050 123 4567, 04 123 4567: 9 to 11 digits from a leading 0. Or 00971 50 123 4567.
const FROM_ZERO = new RegExp(
  String.raw`(?<!\d|\d[.,])(?:0[1-9](?:${JOIN}\d){7,9}|00[ ${DASH}]?[1-9](?:${JOIN}\d){8,14})(?!\d)`,
);

const YEAR = String.raw`(?:19|20)\d\d`;
const DAY = '(?:0?[1-9]|[12]\\d|3[01])';
const MONTH = '(?:0?[1-9]|1[0-2])';
/** 2019, 09.2019, 09.19 or 01.09.2019, with the given separators. */
const date = (by: string) => `(?:(?:(?:${DAY}${by})?${MONTH}${by})(?:${YEAR}|\\d\\d)|${YEAR})`;
// Dates that can only be dates: in full with the year, or a range. A range's hyphen stands apart from the dates' own
// separators, so 05-01-23-04-05 stays a number.
const DATES = new RegExp(
  String.raw`(?<!\d|\d[ .${DASH}/])(?:${YEAR}-\d\d-\d\d|${DAY}([./-])${MONTH}\1${YEAR}|${date('[./-]')}(?: [${DASH}] |[\u2013\u2014])${date('[./-]')}|${date('[./]')}-${date('[./]')}|${MONTH} ${YEAR} [${DASH}] ${YEAR})(?!\d|[./-]\d)`,
  'g',
);
// A figure grouped in threes ("AED 1 050 123 456"), never the tail of a longer number ("0501 234 567") nor one that takes
// a number's first group ("ext 2 050-123-4567").
const GROUPED = new RegExp(String.raw`(?<!\d${JOIN})[1-9]\d{0,2}(?: \d{3})+(?![ .(${DASH}]?\d)`, 'g');
const IDS = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b[0-9a-f]{16,}\b/gi;

/**
 * Whether a text holds a phone number. Compatibility forms, Arabic digits and every kind of space are read as plain ones.
 * shortcut: not found: a number from outside the Gulf with no +, 00 or leading 0, one spelled in words, a number shorter
 * than 9 digits, one written exactly like a date range, or one that reads on from a figure ("2 040 123 456", "2 050 - 123
 * 4567"). Refused though they may be none: dates run together with one separator (01.02.24.05.06, 09-2019-2021), and an
 * amount of twelve digits that starts with a Gulf code (971 501 234 567). A refused pack has no override; add one, or a parser such as libphonenumber, when a pilot pack is refused for a figure.
 */
const holdsPhone = (value: string): boolean => {
  const text = value
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf))
    .replace(IDS, '|');
  return INTERNATIONAL.test(text) || FROM_ZERO.test(text.replace(DATES, '|').replace(GROUPED, '|'));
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
