import { calendarDate, NOTE_MAX, RECIPIENTS_MAX, hasDuplicateEmail } from '@credalent/decisions';
import { auditReasonSchema } from '@credalent/audit';
import { z } from 'zod';
import type { CandidateRow, Skill } from '@/features/ranking/domain/ranking.ts';
import {
  matchPercent,
  scored,
  strengths,
  gap,
  suggestion,
  verifiedPercent,
  type Suggestion,
} from '@/features/ranking/domain/simple.ts';
import type { Recommendation } from '@credalent/interviews';
import type { EmailPreviewState } from './emailPreview.ts';
import { recipientSchema, type ClientView, type PackLink } from './pack.ts';

// AIV-P1-268: "Send the shortlist" in Simple mode (board S.6). Pure: who is ticked by default, the answer-by days, and
// what the client's page carries per person, from Simple mode's shared rules (AIV-P1-263). A claim counts zero in the
// match and the verified share (AGENTS.md 1.6); a suggestion only orders attention (1.5).

/** "N of M skills at your level": the job's skills proven at or above the need, of all of them. A claim never counts. */
export const atLevel = (skills: readonly Skill[]) => ({
  met: skills.filter((s) => s.proven >= s.levelNeeded).length,
  of: skills.length,
});

/**
 * A strength as the client reads it (AIV-P1-471): "inspected" only for work we could inspect; "shown in interview" when
 * an interviewer's rating sets the level; "from the CV" for a claim (it counts zero).
 */
export type ClientStrength = { name: string; source: 'proven' | 'interview' | 'cv' };

export const clientStrengths = (skills: readonly Skill[]): ClientStrength[] =>
  strengths(skills).map((s) =>
    // SAFETY: a level an interviewer's word sets is never called inspected (AGENTS.md 1.6).
    s.source === 'proven' && skills.some((k) => k.name === s.name && k.interview) ? { ...s, source: 'interview' } : s,
  );

/** One person as step 1 lists them and the client's page shows them: the shared rules' figures, never a contact. */
export type ShortlistMember = {
  candidateId: string;
  name: string | null;
  match: number;
  /** Null: nothing backed yet, "not yet available". */
  verified: number | null;
  atLevel: { met: number; of: number };
  strengths: ClientStrength[];
  gap: string | null;
  /** Some proven level rests on an interviewer's rating (AIV-P1-471); absent on links shared before it. */
  interview?: boolean;
};

/** Someone on the job with no score yet (AIV-P1-477): "Who goes in" lists them greyed, with why, and never sends them. */
export type UnscoredRow = { candidateId: string; name: string | null; noEvidence: boolean };

/** What an interviewer recommended on a submitted scorecard (AIV-P1-801): the recruiter's page only, never the client's. */
export type InterviewerSaid = { round: number; roundName: string | null; recommendation: Recommendation };

/** A ranked candidate as step 1 lists them, in rank order, with their suggestion and what interviewers recommended. */
export type ShortlistRow = ShortlistMember & { suggestion: Suggestion; interviewers: InterviewerSaid[] };

export const shortlistRows = (
  rows: readonly CandidateRow[],
  said: ReadonlyMap<string, InterviewerSaid[]> = new Map(),
): ShortlistRow[] =>
  scored(rows).map((r) => ({
    candidateId: r.personId,
    name: r.name,
    match: matchPercent(r.score),
    verified: verifiedPercent(r.score),
    atLevel: atLevel(r.score.skills),
    strengths: clientStrengths(r.score.skills),
    gap: gap(r.score.skills),
    interview: r.score.skills.some((k) => k.interview),
    suggestion: suggestion(r.score),
    interviewers: said.get(r.personId) ?? [],
  }));

/** Ticked by default: everyone suggested "Interview". A tick is a draft; nothing is shared until "Send". */
export const defaultTicks = (rows: readonly ShortlistRow[]) =>
  rows.filter((r) => r.suggestion === 'interview').map((r) => r.candidateId);

/**
 * Why there is nothing ticked to send yet: no approved scoring guide; people already interviewed (`interviewed`, at
 * "Chosen for interview" or later) to add to a decision pack (AIV-P1-477), or with those already in one (`inPack`,
 * AIV-P1-689); or no one at Interview. Null when there is.
 */
export const sendReason = (
  guide: boolean,
  rows: readonly ShortlistRow[],
  interviewed = 0,
  inPack = 0,
): 'noGuide' | 'interviewed' | 'inPack' | 'noInterview' | null => {
  if (!guide) return 'noGuide';
  if (defaultTicks(rows).length > 0) return null;
  if (interviewed > 0) return 'interviewed';
  return inPack > 0 ? 'inPack' : 'noInterview';
};

/**
 * Where the job's decision stands. `recorded`: the newest decided pack, who recorded it and when. `none`: the newest
 * pack still open (null when the job has none) and whether this reader may record on it (`decision.record`).
 */
export type DecisionState =
  | { state: 'none'; packId: string | null; mayDecide: boolean }
  | { state: 'recorded'; packId: string; by: string | null; at: Date };

/** The packs (newest first) that carry the decision state: the newest decided one, else the newest open one. */
export const decisionPackOf = (
  packs: readonly { id: string; status: string }[],
): { id: string; decided: boolean } | null => {
  const pack = packs.find((p) => p.status === 'decided') ?? packs[0];
  return pack ? { id: pack.id, decided: pack.status === 'decided' } : null;
};

/** UAE working days: Saturday and Sunday off. */
const weekday = (isoDate: string) => ![0, 6].includes(new Date(`${isoDate}T12:00:00Z`).getUTCDay());
const nextDay = (isoDate: string) =>
  new Date(Date.parse(`${isoDate}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The workday counts offered for "Ask for an answer by". */
// shortcut: 2, 3 and 5 working days, Saturday and Sunday off, are the ticket's owner-confirmable proposal; read the
// workspace's working week from its settings once a pilot works another one.
const ANSWER_IN = [2, 3, 5] as const;

/** "Ask for an answer by": 2, 3 and 5 working days after today in the workspace's time zone, as YYYY-MM-DD. */
export function answerByChoices(now: Date, timeZone: string): string[] {
  const choices: string[] = [];
  let day = calendarDate(now, timeZone);
  for (let workdays = 0; choices.length < ANSWER_IN.length;) {
    day = nextDay(day);
    if (!weekday(day)) continue;
    workdays += 1;
    if ((ANSWER_IN as readonly number[]).includes(workdays)) choices.push(day);
  }
  return choices;
}

/**
 * What the client's page carries besides the pack's preview (AIV-P1-268, drawn by AIV-P1-269): the answer-by day, who
 * the recruiter is, the job's applicants and location, and each person's figures. Absent on links shared before it.
 */
export type SimpleView = {
  /** "Shortlist for Falcon Pay": the agency client the job is for, or null in-house. */
  client: string | null;
  answerBy: string | null;
  /** The recruiter by display name, never an address. */
  recruiter: string;
  applicants: number;
  /** Applicants not assessed yet (AIV-P1-471): "3 not assessed yet", never judged; absent on links shared before it. */
  notAssessed?: number;
  location: string | null;
  members: ShortlistMember[];
};

/**
 * The view's Simple part, per person in the order given. Built from named fields only, so nothing else a row carries
 * (its stage, a file name) can reach the client (AGENTS.md 1.9).
 */
export const simpleViewOf = (input: Omit<SimpleView, 'members'>, members: readonly ShortlistMember[]): SimpleView => ({
  ...input,
  members: members.map(
    ({ candidateId, name, match, verified, atLevel: level, strengths: top, gap: short, interview }) => ({
      candidateId,
      name,
      match,
      verified,
      atLevel: level,
      strengths: top,
      gap: short,
      ...(interview !== undefined && { interview }),
    }),
  ),
});

/**
 * The pack a send reuses (AIV-P1-477): the job's open pack holding exactly the ticked people with no link ever made,
 * so sending never creates a second pack of the same people. Null: a new pack is made.
 */
export function reusablePackId(
  packs: readonly { id: string; status: string; candidateIds: readonly string[]; shared: boolean }[],
  candidateIds: readonly string[],
): string | null {
  const wanted = new Set(candidateIds);
  const same = (ids: readonly string[]) => ids.length === wanted.size && ids.every((id) => wanted.has(id));
  return packs.find((p) => p.status === 'ready' && !p.shared && same(p.candidateIds))?.id ?? null;
}

/** "Send to Huda": the ticked people, 1 to 10 recipients, the answer-by day, the reminder and the note. */
export const sendShortlistSchema = z
  .strictObject({
    jobId: z.uuid(),
    candidateIds: z.array(z.uuid()).min(1).max(50),
    /** "Recommend to the client" (AIV-P1-471): only ticked people; nobody by default. */
    recommended: z.array(z.uuid()).max(50).default([]),
    recipients: z
      .array(recipientSchema)
      .min(1)
      .max(RECIPIENTS_MAX)
      .refine((rows) => !hasDuplicateEmail(rows.map((r) => r.email)), 'duplicate_email'),
    answerBy: z.iso.date(),
    remind: z.boolean(),
    note: z.string().trim().max(NOTE_MAX),
    /** The person's reason, each link's audit note (AIV-P1-517). */
    reason: auditReasonSchema,
  })
  .refine((input) => input.recommended.every((id) => input.candidateIds.includes(id)), 'recommended_not_ticked');
export type SendShortlistInput = z.input<typeof sendShortlistSchema>;

/**
 * `sent`: the emails wait out "Undo send". `linked`: sending is off here. Either way each link is returned once to copy
 * (AIV-P1-477), so the client can act when an email does not arrive; only its hash is stored.
 */
export type SendResult =
  | { status: 'sent'; links: { client: string; url: string }[] }
  | { status: 'linked'; links: { client: string; url: string }[] }
  | { status: 'error'; error: 'invalid' | 'rawData' | 'failed' };

/** The latest send on the job, as "Sent" tracks it. */
export type SentShortlist = {
  packId: string;
  /** The first recipient's name: "We will tell you the moment Huda answers". */
  client: string;
  sharedAt: Date;
  /** Sent today in the workspace's time zone: "Today 11:20". */
  today: boolean;
  /** Whether "Undo send" still applies (every link live and within the window); else "Revoke link". */
  undoUntil: Date | null;
  /** The first link opened, or null ("Not yet"). */
  openedAt: Date | null;
  /** People the client chose for, of the pack's. */
  decided: number;
  of: number;
  /** The pack's people with a scheduled interview on this job. */
  interviews: number;
  /** Each live link, to revoke. */
  links: { shareId: string; client: string }[];
};

/** The send page as the server hands it to the browser (AIV-P1-268). */
export type SendPage = {
  jobId: string;
  job: string;
  /** "Send the shortlist to Falcon Pay": the agency client, or null in-house. */
  client: string | null;
  /** The job's location and how many people applied, as the client's page names them. */
  location: string | null;
  applicants: number;
  /** On the job with no result yet: "3 not assessed yet" on the client's page (AIV-P1-471). */
  notAssessed: number;
  /** People at "Chosen for interview" or later still to add to a decision pack (AIV-P1-477), and those in one. */
  interviewed: number;
  inPack: number;
  rows: ShortlistRow[];
  /** Not scored yet, in rank order: listed in "Who goes in" with why, never ticked (AIV-P1-477). */
  unscored: UnscoredRow[];
  /** Whether the job has an approved scoring guide; without one nothing is ranked or sent. */
  guide: boolean;
  decision: DecisionState;
  /** The job's hiring owner, offered as the recipient; null when the job has none. */
  recipient: { name: string; email: string } | null;
  answerBy: string[];
  /** Whether email leaves here (OUTBOUND); off, the links are shown once to copy and no reminder is offered. */
  outbound: boolean;
  /** The workspace's `clientShareLinkDays`: how long a link made now works (AIV-P1-477). */
  linkDays: number;
  /** For the preview: the workspace's name and the recruiter's. */
  workspace: string;
  sender: string;
  sent: SentShortlist | null;
  earlier: PackLink[];
};

/** "Send the shortlist" as the page draws it; the controller below builds it. */
/**
 * What each recipient row is missing (AIV-P1-477): a name, a valid email, or an email given twice. "Send" stays off
 * until every row is complete, and each field says what it lacks once the person has left it (AIV-P1-801).
 */
export function recipientErrors(rows: readonly { name: string; email: string }[]): SendView['errors'] {
  const seen = new Set<string>();
  return rows.map(({ name, email }) => {
    const parsed = recipientSchema.safeParse({ name, email });
    const fields = new Set(parsed.success ? [] : parsed.error.issues.map((i) => i.path[0]));
    const key = email.trim().toLowerCase();
    const duplicate = !fields.has('email') && seen.has(key);
    seen.add(key);
    return {
      ...(fields.has('name') && { name: true as const }),
      ...(fields.has('email') ? { email: 'invalid' as const } : duplicate && { email: 'duplicate' as const }),
    };
  });
}

export type SendView = {
  /** True after a send (or with one on the page) until "Send another shortlist". */
  showSent: boolean;
  onAnother: () => void;
  ticked: ReadonlySet<string>;
  onTick: (candidateId: string, on: boolean) => void;
  /** "Recommend to the client" (AIV-P1-471): ticked people only; off by default. */
  recommended: ReadonlySet<string>;
  onRecommend: (candidateId: string, on: boolean) => void;
  /** Maybe and Needs more evidence are listed too: lower-ranked people stay reachable (AGENTS.md 1.5). */
  everyone: boolean;
  onEveryone: () => void;
  /** `owner`: the job's hiring owner, offered first and drawn as a card. */
  recipients: { key: number; name: string; email: string; owner: boolean }[];
  onRecipientChange: (index: number, field: 'name' | 'email', value: string) => void;
  /** A field was left: from then on it says what it lacks (AIV-P1-801). */
  onRecipientBlur: (index: number, field: 'name' | 'email') => void;
  onAdd: (() => void) | null;
  onRemove: (index: number) => void;
  errors: { name?: true; email?: 'invalid' | 'duplicate' }[];
  answerBy: string;
  onAnswerBy: (day: string) => void;
  remind: boolean;
  onRemind: (on: boolean) => void;
  note: string;
  onNote: (note: string) => void;
  noteTooLong: boolean;
  previewing: boolean;
  onPreview: (open: boolean) => void;
  /** The page the send would store now (AIV-P1-801), read when the preview opens. */
  clientPage: { status: 'loading' } | { status: 'failed' } | { status: 'ready'; view: ClientView };
  /** Disabled until someone is ticked and every recipient has a name and a valid email (AIV-P1-477). */
  canSend: boolean;
  /** Some recipient still lacks a name or a valid email: why Send is off, said beside it (AIV-P1-801). */
  recipientIncomplete: boolean;
  pending: boolean;
  error: 'failed' | 'rawData' | 'invalid' | null;
  /** The send's preview-confirm card (AIV-P1-477): "Send to {client}" opens it; only its Confirm shares. */
  confirming: boolean;
  onConfirming: (open: boolean) => void;
  /** The invitation email as it will leave (AIV-P1-551), read when the card opens; `off` where no email leaves. */
  email: EmailPreviewState;
  /** The card's Confirm: resolves once the send answered; rejects when it failed, and the card says so. */
  onSend: () => Promise<void>;
  /** "Reason, recorded in the audit log" for the send (AIV-P1-517): the card's Send waits for it. */
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Each link of the send (or a reissued one), shown once to copy; `emailed` when each also went by email. */
  linked: { client: string; url: string }[] | null;
  emailed: boolean;
  /** The link last copied, so its button says "Copied". */
  copied: string | null;
  onCopy: (url: string) => void;
  /** "Issue a new link" (AIV-P1-477): the share whose confirm is open, and its Confirm. */
  reissuing: string | null;
  onReissuing: (shareId: string | null) => void;
  /** The new link's reason, its audit note (AIV-P1-517). */
  reissueReason: string;
  onReissueReason: (reason: string) => void;
  /** The last confirm was refused by the plan (AIV-P5-043): the card says so. */
  reissueLocked: boolean;
  onReissue: (shareId: string, client: string) => Promise<void>;
  /** "Undo send" while its window lasts. */
  undoOpen: boolean;
  undoing: boolean;
  undo: 'undone' | 'expired' | 'failed' | null;
  onUndo: () => void;
  revoking: string | null;
  revokeFailed: boolean;
  onRevoke: (shareId: string) => void;
};
