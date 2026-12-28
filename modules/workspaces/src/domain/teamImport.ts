// "Add many at once" (AIV-P2-210, AIV-P2-211): what is wrong with each row of a list of new people, and who can be sent.
// Pure, and the one copy of the rules: the page shows them and the worker asks again before each invitation. Names and
// emails are personal data: never log one.
import { z } from 'zod';
import type { AssignableRole } from './workspace.ts';

/** The most people one list holds, and how long one that is not sent is kept. */
export const TEAM_IMPORT_MAX = 500;
export const TEAM_IMPORT_KEEP_DAYS = 30;
/** A send still unfinished after this has stopped (its messages were lost): its rows can be corrected or sent again. */
export const SEND_STOPPED_MS = 30 * 60_000;

/** The roles a list can give: a hiring owner or an interviewer needs a job, which the list does not carry. */
export const LIST_ROLES = ['admin', 'recruiter'] as const satisfies readonly AssignableRole[];
export type ListRole = (typeof LIST_ROLES)[number];

/** One person as the file says it, trimmed. */
export type ListedPerson = { name: string; email: string; role: string; groupName: string };

export const ROW_PROBLEMS = [
  'email',
  'member',
  'invited',
  'twice',
  'no_role',
  'needs_job',
  'unknown_role',
  'group',
] as const;
export type RowProblem = (typeof ROW_PROBLEMS)[number];

/**
 * Why a confirmed row was not sent: it needs correcting (someone joined meanwhile), places ran out, whoever sent the
 * list may no longer add people, the workspace is paused, or it kept failing.
 */
export const NOT_SENT_REASONS = ['check', 'places', 'sender', 'paused', 'failed'] as const;
export type NotSentReason = (typeof NOT_SENT_REASONS)[number];

export type TeamImportRow = ListedPerson & { id: string; sending: boolean; notSent: NotSentReason | null };
/** A sealed email per role (`@credalent/notifications` prepareEmail); opaque here. */
export type PreparedEmails = Partial<Record<ListRole, string>>;
export type TeamImport = {
  id: string;
  fileName: string;
  keptSince: Date;
  sentBy: string | null;
  sentAt: Date | null;
  sentTotal: number;
  sentCount: number;
  emails: PreparedEmails | null;
  askedPlaces: number | null;
};

// The words a file may use: English, like the empty list's columns.
const ROLE_WORDS: Record<string, ListRole | 'needs_job'> = {
  admin: 'admin',
  'workspace admin': 'admin',
  recruiter: 'recruiter',
  'hiring owner': 'needs_job',
  interviewer: 'needs_job',
};
const plain = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
const roleWord = (role: string) => (Object.hasOwn(ROLE_WORDS, plain(role)) ? ROLE_WORDS[plain(role)] : undefined);

/** The role a row gives, or null when it names none a list can give ("Owner" included, ADR-029 point 10). */
export const listRole = (role: string): ListRole | null => {
  const word = roleWord(role);
  return word === undefined || word === 'needs_job' ? null : word;
};

/** The group a row names, as `checkRows` reads it, the same name in any case first; null for none. */
export const listGroup = <G extends { name: string }>(groupNameTyped: string, groups: readonly G[]): G | null =>
  groups.find((group) => group.name.toLowerCase() === groupNameTyped.trim().toLowerCase()) ??
  groups.find((group) => plain(group.name) === plain(groupNameTyped)) ??
  null;

// The check an invitation's email goes through when it is queued, so no ready row is refused there.
const wholeEmail = z.email().max(254);

const lower = (emails: Iterable<string>) => new Set(Array.from(emails, (email) => email.trim().toLowerCase()));

/**
 * The first thing wrong with each row, in the list's order; null for a ready one. `onTeam` holds the team's emails,
 * `invited` those of the invitations still open (each holds its place already) and `groups` the workspace's group
 * names. Of an email listed twice the first row stands and the later ones are flagged, so leaving those out is the
 * whole fix.
 */
export function checkRows(
  rows: readonly ListedPerson[],
  onTeam: Iterable<string>,
  invited: Iterable<string>,
  groups: Iterable<string>,
): (RowProblem | null)[] {
  const [team, open] = [lower(onTeam), lower(invited)];
  const known = new Set(Array.from(groups, plain));
  const seen = new Set<string>();
  return rows.map((row) => {
    const email = row.email.trim().toLowerCase();
    if (!wholeEmail.safeParse(email).success) return 'email';
    const twice = seen.has(email);
    seen.add(email);
    if (team.has(email)) return 'member';
    if (open.has(email)) return 'invited';
    if (twice) return 'twice';
    if (row.role.trim() === '') return 'no_role';
    const word = roleWord(row.role);
    if (word === undefined) return 'unknown_role';
    if (word === 'needs_job') return 'needs_job';
    return row.groupName.trim() !== '' && !known.has(plain(row.groupName)) ? 'group' : null;
  });
}

/** Whether a send is running: its rows then wait their turn and the list cannot be changed. */
export const isSending = (
  list: Pick<TeamImport, 'sentAt'>,
  rows: readonly Pick<TeamImportRow, 'sending'>[],
  now: Date,
): boolean =>
  rows.some((row) => row.sending) && !!list.sentAt && now.getTime() - list.sentAt.getTime() < SEND_STOPPED_MS;

/**
 * What a list does to the places: every ready row uses one (admins and recruiters pay, ADR-029 point 12). `first` is how
 * many of them fit now, in list order; `free` null means nothing is limited.
 */
export const listPlaces = (ready: number, free: number | null) => {
  const first = free === null ? ready : Math.min(ready, Math.max(0, free));
  return { need: ready, first, short: ready - first };
};
