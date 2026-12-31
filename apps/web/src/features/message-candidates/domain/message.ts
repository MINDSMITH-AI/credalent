import type { DecisionValue } from '@credalent/decisions';
import type { MessageStatus, TemplateName } from '@credalent/notifications';
import { z } from 'zod';

// AIV-P2-073, AIV-P2-074: Message candidates (board 6.5). Pure: what each kind sends, who may get it, the personal
// fields and the subject check. The server applies every rule here again; the page only shows them early.

/** "What are you sending?": a recorded decision's email, or the recruiter's own message. */
export const KINDS = ['advance', 'not_advanced', 'own'] as const;
export type Kind = (typeof KINDS)[number];

export const TEMPLATE: Record<Kind, TemplateName> = {
  advance: 'decision-advance',
  not_advanced: 'decision-not-advanced',
  own: 'recruiter-message',
};

/** The decision emails' templates: a pack's rows read only these. */
export const DECISION_TEMPLATES: readonly TemplateName[] = [TEMPLATE.advance, TEMPLATE.not_advanced];

/** The recorded decision a decision email may go to; Hold has none (AGENTS.md 1.5: nobody is left without an answer). */
export const DECISION_OF: Record<Exclude<Kind, 'own'>, DecisionValue> = {
  advance: 'advance',
  not_advanced: 'do_not_advance',
};

/** Whether the person is hired on the pack: no decision email exists for a hire (AIV-P1-785), the recruiter writes it. */
export const isHired = (pack: { hires: readonly { candidateId: string }[] }, candidateId: string) =>
  pack.hires.some((h) => h.candidateId === candidateId);

/** The personal fields each kind offers: no evidence or score field anywhere (AIV-P2-074). */
export const FIELDS = {
  advance: ['firstName', 'job', 'round'],
  not_advanced: ['firstName', 'job', 'round'],
  own: ['firstName', 'job'],
} as const;
export type Field = (typeof FIELDS)[Kind][number];

/**
 * Each personal field written out, as `tokens` names them ("[First name]"), replaced by this person's own value. A field
 * the kind does not offer stays as written.
 */
export function fillFields(
  text: string,
  kind: Kind,
  tokens: Record<Field, string>,
  values: { firstName: string | null; job: string; round: string | null },
): string {
  return FIELDS[kind].reduce((filled, field) => {
    const value =
      field === 'firstName' ? (values.firstName ?? '') : field === 'job' ? values.job : (values.round ?? '');
    return filled.split(tokens[field]).join(value);
  }, text);
}

// "scored", "ranked", "rating", "points", "75%", "75/100", "75 of 100": what reads as a score in a subject line.
const SCORE = /\b(scor\w*|rank\w*|rat(ed|ing)|points?)\b|\d+\s*(%|\/\s*\d+|of\s+\d+)/i;

// shortcut: any part of a recipient's name as a word is refused, so a first name that is also a common word ("Hope")
// refuses a subject that uses that word; match whole names only if pilot recruiters hit it.
/**
 * Why the subject may not go out (AIV-P2-073): it holds a recipient's name (any part of it, as a word) or a score.
 * Null when it may. Every email carries the same subject, so it is checked against every recipient's name.
 */
export function subjectProblem(subject: string, names: readonly (string | null)[]): 'subject' | null {
  if (SCORE.test(subject)) return 'subject';
  const words = new Set(subject.toLowerCase().split(/[^\p{L}\p{N}'-]+/u));
  const named = names.some((name) =>
    (name ?? '')
      .toLowerCase()
      .split(/\s+/)
      .some((part) => part.length > 1 && words.has(part)),
  );
  return named ? 'subject' : null;
}

/** "When" (AIV-P2-075): now, or tomorrow at 09:00 in the workspace's time zone, worked out on the server. */
export const WHEN = ['now', 'tomorrow'] as const;
export type When = (typeof WHEN)[number];

/**
 * Where an email stands: its send log status, or `scheduled` while a scheduled send waits for its time (AIV-P2-075).
 */
// A held email (AIV-P2-163) went to no one: the candidate's emails never list one.
export type Delivery = Exclude<MessageStatus, 'held'> | 'scheduled';
/** A scheduled email waits `queued` with a send time; any other row is its status. */
export const deliveryOf = (email: { status: Exclude<MessageStatus, 'held'>; sendAfter: Date | null }): Delivery =>
  email.status === 'queued' && email.sendAfter ? 'scheduled' : email.status;

/** The send log's "Not delivered" (AIV-P1-170): failed or bounced. */
export const notDelivered = (status: Delivery | null): boolean => status === 'failed' || status === 'bounced';

/** One person on the page: an opaque application id, their name, whether an email can reach them, and their email's state. */
export type Recipient = {
  applicationId: string;
  name: string | null;
  /** An email address is on record (never sent to the browser). */
  reachable: boolean;
  /** Their decision email of this pack, or their message of this send: where it stands; null before any. */
  delivery: Delivery | null;
};

/** The page as the server hands it to the browser. */
export type MessagePage = {
  jobId: string;
  job: string;
  workspace: string;
  /** "Edit branding": workspace settings are the admin's (`workspace.settings`). */
  mayBrand: boolean;
  /** The recruiter by display name: "Replies go to you, Ayesha Perera." */
  sender: string;
  /** Whether email leaves here (OUTBOUND); off, each person has "Copy email" and there is no "Send" (AIV-P1-212). */
  outbound: boolean;
  /** The kind the page opens on: "Your own message" from the ranking, else the first decision with someone in it. */
  kind: Kind;
  /** The decided pack whose decisions the emails tell, or null when the job has none. */
  decisions: {
    packId: string;
    recordedBy: string | null;
    recordedAt: Date;
    advance: Recipient[];
    not_advanced: Recipient[];
    /** Recorded Hold: no decision email exists for them (AGENTS.md 1.5), so they are listed, never sent to. */
    hold: Recipient[];
  } | null;
  /** The people selected in the ranking, or null when the page was not opened from it. */
  selection: Recipient[] | null;
  /** "Round 2, evidence defence": the job's next round from its plan, or null ("the next stage"). */
  round: string | null;
  /** The subject and text each kind starts from, the job and round already in them. */
  drafts: Record<Kind, { subject: string; text: string }>;
  /** The id of the one send a confirm of this page makes (a recruiter's own message): a repeat queues nothing more. */
  sendId: string;
  /** Back to the ranking, with the selection kept. */
  rankingHref: string;
};

/** The most people one message goes to: the ranking offers "Message" up to this many. */
export const MAX_MESSAGE = 50;
const ids = z.array(z.uuid()).min(1).max(MAX_MESSAGE);

/** What the person wrote, for whom: the trust boundary of every action on the page (AGENTS.md 3.7). */
const messageSchema = z.strictObject({
  jobId: z.uuid(),
  kind: z.enum(KINDS),
  /** The decided pack, for a decision email. */
  packId: z.uuid().nullable(),
  applicationIds: ids,
  subject: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(5000),
});
export type MessageInput = z.infer<typeof messageSchema>;

// "Send now" unless the person chose "Tomorrow at 09:00" (AIV-P2-075).
export const sendSchema = messageSchema.extend({ sendId: z.uuid(), when: z.enum(WHEN).default('now') });
/**
 * "Send all N" (AIV-P1-515): the decision emails of every group of a pack. `confirmed` marks the request as coming from
 * the confirm card (one without it is refused whole); it is not the control: the server re-checks every recipient, the
 * pack decision, authorisation and the OUTBOUND gate, as for a single send.
 */
export const sendAllSchema = z.strictObject({
  confirmed: z.literal(true),
  jobId: z.uuid(),
  packId: z.uuid(),
  sendId: z.uuid(),
  when: z.enum(WHEN).default('now'),
  messages: z
    .array(
      messageSchema.pick({ applicationIds: true, subject: true, text: true }).extend({
        kind: z.enum(['advance', 'not_advanced']),
      }),
    )
    .min(1)
    .max(2)
    .refine((m) => new Set(m.map((x) => x.kind)).size === m.length),
});
export type SendAllInput = Omit<z.infer<typeof sendAllSchema>, 'confirmed'>;
/** One person's preview, or their copied email where sending is off. */
export const oneSchema = messageSchema.extend({ applicationId: z.uuid() });

/** `subject`: a name or score in the subject line. `recipients`: someone not on this job or without that decision. */
export type MessageError = 'subject' | 'recipients' | 'noEmail' | 'emailOff' | 'failed';
export type SendResult = { status: 'sent'; count: number } | { status: 'error'; error: MessageError };
export type OneResult = { status: 'ready'; subject: string; text: string } | { status: 'error'; error: MessageError };

/** Message candidates as the page draws it; `useMessageController` builds it. */
export type MessageView = {
  /** The kinds with someone to send to, in order. */
  kinds: Kind[];
  kind: Kind;
  onKind: (kind: Kind) => void;
  people: Recipient[];
  subject: string;
  text: string;
  /** The draft of each kind as it stands now, with the recruiter's edits. */
  drafts: Record<Kind, { text: string }>;
  onSubject: (subject: string) => void;
  onText: (text: string) => void;
  fields: readonly Field[];
  /** The message box, so a personal field is written where its cursor is. */
  opening: { current: HTMLTextAreaElement | null };
  onInsert: (field: Field) => void;
  subjectError: 'subject' | null;
  /** The person "Preview as" shows. */
  shown: Recipient | null;
  onPreviewAs: (applicationId: string) => void;
  preview: { status: 'loading' | 'failed' | 'empty' } | { status: 'ready'; subject: string; text: string };
  canReview: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  error: MessageError | null;
  sent: boolean;
  when: When;
  onWhen: (when: When) => void;
  onSend: () => Promise<void>;
  /** "Send all N": every decision group with someone still to email, in one preview-confirm. */
  all: {
    groups: { kind: 'advance' | 'not_advanced'; people: Recipient[]; subject: string; text: string }[];
    count: number;
    canSend: boolean;
    open: boolean;
    error: MessageError | null;
    onOpenChange: (open: boolean) => void;
    onSend: () => Promise<void>;
  };
  copied: { name: string | null; ok: boolean } | null;
  onCopy: (person: Recipient) => Promise<void>;
};

/**
 * One email on a candidate's profile: which kind (null: another email), when, where it stands, and when a scheduled
 * one goes (AIV-P2-075).
 */
export type TimelineEmail = {
  messageId: string;
  kind: Kind | null;
  at: Date;
  status: Delivery;
  sendAfter: Date | null;
};

/** What "Emails" on a candidate's profile does: "Cancel" on a scheduled email (AIV-P2-075). */
export type EmailListView = {
  /** The email being cancelled, so its button waits. */
  cancelling: string | null;
  /** The last cancel's outcome, announced; null before any. */
  outcome: 'cancelled' | 'failed' | null;
  /** The "Emails" heading, where focus goes once the cancelled row's button is gone. */
  heading: { current: HTMLHeadingElement | null };
  onCancel: (messageId: string) => Promise<void>;
};

/** The kind a template is, or null for any other email. */
export const kindOf = (template: TemplateName): Kind | null => KINDS.find((k) => TEMPLATE[k] === template) ?? null;

/** The ranking's address with the people kept selected: opaque application ids only (AGENTS.md 1.2). */
export const messageHref = (jobId: string, query: { pack?: string; selected?: readonly string[] }) =>
  `/app/jobs/${jobId}/message${
    query.selected?.length ? `?selected=${query.selected.join(',')}` : query.pack ? `?pack=${query.pack}` : ''
  }`;
