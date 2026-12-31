import type { AsksFor, FactAsk, FollowUpPolicy, OpenClaim, RequestQuestion, RequestState } from '@credalent/evidence';
import type { FactsBlockView } from './facts.ts';
import type { QuestionEditorView, WordingView } from './questions.ts';
import { auditReasonSchema } from '@credalent/audit';
import { z } from 'zod';

export { REASON_MAX } from '@credalent/audit';

// AIV-P1-038: an evidence request's message, drafted for one person and one role and shown as a preview. Pure.

/** `competencyId` asks for that competency (AIV-P1-455): an id only, never the ask's words, which the server reads. */
export const openInput = z
  .object({
    candidateId: z.uuid(),
    jobId: z.uuid(),
    competencyId: z.uuid().optional(),
    /** A CV link that could not be read (AIV-P1-500): an id only, never the address, which the server reads. */
    linkSourceId: z.uuid().optional(),
    /** Asks to be shown one required skill (AIV-P1-564): its id only, whose words the server reads. */
    skillId: z
      .string()
      .regex(/^(platform|workspace):[\w.-]{1,120}$/)
      .optional(),
    /** A draft for the recruiter's own questions and the practical facts only (AIV-P2-163), also for someone held. */
    questionsOnly: z.literal(true).optional(),
  })
  .refine((v) => [v.competencyId, v.linkSourceId, v.skillId].filter((id) => id !== undefined).length <= 1);

/**
 * A competency ask (AIV-P1-455, AIV-P1-466): a competency nothing on file speaks to, named with the approved rubric's
 * "Evidence expected" line. The workspace's own words, so the message states it plainly, never as the candidate's quote.
 */
export type CompetencyAsk = { name: string | null; expected: string };

/**
 * A request's items as the preview, the send's check and the assistant read them: the claim sentences the template
 * quotes, and the competency asks named from the approved rubric (null for one no longer on it). Pass the items in the
 * evidence module's `inAskOrder` (AIV-P1-466): the asks keep the order they come in.
 */
export function requestItems(items: readonly OpenClaim[], rubric: readonly { id: string; name: string }[]) {
  return {
    // Each claim sentence once, in the request's order, as the evidence module's `claimGroups` asks it (AIV-P1-172): a
    // type-only import keeps the module out of the browser bundle.
    claims: [...new Set(items.filter((i) => i.itemId !== null).map((i) => i.claim))],
    // A competency ask, then each skill an item asks about (AIV-P1-564), named by the skill; an item asking only for
    // skills has no line of its own.
    asks: items.flatMap((i) => [
      ...(i.itemId === null && !i.sourceId && i.claim
        ? [{ name: rubric.find((c) => c.id === i.competencyId)?.name ?? null, expected: i.claim }]
        : []),
      ...(i.skills ?? []).map((s) => ({ name: s.name, expected: s.ask })),
    ]),
    // The CV links Credalent could not open (AIV-P1-500): the address is the recruiter's to see in the preview, and
    // never reaches the message (the template names the item, not the address).
    links: items.flatMap((i) => (i.sourceId ? [i.claim] : [])),
  };
}

export const MESSAGE_MAX = 5000;
export const saveInput = z.object({ requestId: z.uuid(), message: z.string().trim().min(1).max(MESSAGE_MAX) });

/**
 * A claim or competency ask as the upload page will word it (AIV-P2-163), keyed as the page keys it: `text` is the
 * person's wording when they gave one (`worded`), else the claim as recorded or the rubric's line.
 */
export type RequestItemView = {
  key: string;
  kind: 'claim' | 'ask';
  name: string | null;
  text: string;
  worded: boolean;
  /** What the upload page asks this item to be shown with (AIV-P1-561). */
  asksFor?: AsksFor;
  /** The skills it asks to be shown (AIV-P1-564), by name; the upload page lists them under the item. */
  skills?: string[];
};

/** One candidate's draft as the server hands it to the browser. */
export type DraftPreview = {
  requestId: string;
  /** A message already saved on the draft (a person's edit): shown as it is. */
  saved: string | null;
  /** The open claims the request names, in the request's order. */
  claims: string[];
  /** The competencies it asks about with nothing on file, in the request's order. */
  asks: CompetencyAsk[];
  /** The CV links Credalent could not open that it asks for the work behind (AIV-P1-500), as the candidate gave them. */
  links: string[];
  /** The model's phrase for each claim and its examples; null when the template stands in. */
  drafted: { phrases: string[]; examples: string[] } | null;
  /**
   * The request asks for a public repository because the CV lists a GitHub profile Credalent could not read: its own
   * item (AIV-P1-210), listed after the claims, which the person may leave out unless it is the only one.
   */
  listedProfile: boolean;
  /** The request asks the candidate to prove the GitHub account (AIV-P2-111), last; it cannot be left out. */
  confirmLogin: boolean;
  /** No email on file for the candidate (AIV-P1-286): one request goes by a copied link. */
  noEmail?: boolean;
  /** The claims and asks as the upload page words them, each one's wording editable (AIV-P2-163). */
  items?: RequestItemView[];
  /** The recruiter's own questions and work sample on the draft (AIV-P2-163). */
  questions?: RequestQuestion[];
  /** The approved rubric's competencies, which a work sample may be for. */
  competencies?: { id: string; name: string }[];
  /** The parts of the "Practical facts" block the draft asks (AIV-P2-163); none, no block. */
  facts?: FactAsk[];
};

export type OpenOutcome =
  | { status: 'ready'; draft: DraftPreview }
  /**
   * A request still waiting whose link "Make a new link" may replace (AIV-P1-204): sent by a copied link, or by email
   * with its link expired (AIV-P2-163); `state` is its status chip's.
   */
  | { status: 'linkSent'; requestId: string; state: RequestState }
  /** `notAssessed` (AIV-P2-160): a held person is assessed fully first. */
  | { status: 'nothing' | 'notAssessed' | 'alreadySent' | 'failed' };
export type SaveOutcome = { ok: boolean };

/** "Try again" on a message the model did not draft (AIV-P1-783): its parts now, or null when it still did not. */
export const redraftInput = z.object({ requestId: z.uuid() });
export type RedraftOutcome = { drafted: DraftPreview['drafted'] };

/** "Send request" or "Send N requests" (AIV-P1-039): each draft with the message the person confirmed. */
export const sendInput = z.object({
  requests: z
    .array(
      z.object({
        requestId: z.uuid(),
        message: z.string().trim().min(1).max(MESSAGE_MAX),
        /** The person left the listed-profile item out (AIV-P1-210). */
        withoutListedProfile: z.boolean().optional(),
        /**
         * "I sent it" (AIV-P2-163): the token of the link `prepareEvidenceRequestLink` made, which the person copied or
         * shared; the request goes by that link and Credalent emails nothing. Absent, Credalent emails it.
         */
        portalToken: z
          .string()
          .regex(/^[\w-]{43,128}$/)
          .optional(),
      }),
    )
    .min(1)
    .max(50),
  followUp: z.boolean(),
  /** The person's reason, the audit note of each request sent (AIV-P1-517); never an email address. */
  reason: auditReasonSchema,
});
export type SendInput = z.infer<typeof sendInput>;
/** A new upload-page link, shown once (AIV-P1-204): `path` is `portalPath(token)`, the opaque token only. */
export type Linked = { status: 'linked'; path: string };
/** Why Credalent cannot email it (AIV-P1-286): sending is off here, or the candidate has no email on file. */
export type LinkReason = 'off' | 'noEmail';
/**
 * Sent, all of them; or none, with why: one was sent already, still the unedited template, has no email, or nothing
 * went through ("Not sent", AIV-P2-163: nothing was saved or queued, so "Try again" sends it). `noEmail` carries that
 * person's opaque request id only, so the preview names them from what it already shows (AIV-P1-213); never a name
 * (AGENTS.md 1.2).
 */
export type SendOutcome =
  | { status: 'sent'; count: number }
  /** `nothing` (AIV-P2-163): a questions-only draft with no question and no practical facts asks nothing. */
  | { status: 'alreadySent' | 'notAssessed' | 'unedited' | 'nothing' | 'failed' }
  | { status: 'noEmail'; requestId: string };

/** "Copy link" or "Share on WhatsApp" on a draft (AIV-P2-163): its link, which opens nothing until "I sent it". */
export const prepareInput = z.object({ requestId: z.uuid() });
/** `token` comes back with "I sent it", so the request goes by the link the person sent; never stored in the browser. */
export type PrepareOutcome =
  | { status: 'prepared'; path: string; token: string }
  | { status: 'alreadySent' | 'notAssessed' | 'nothing' | 'failed' };

/**
 * The text "Copy link" copies and "Share on WhatsApp" carries (AIV-P2-163): the one generic line and the link, never a
 * name, an address or the message, since a share address carries its text in the query string (AGENTS.md 1.2).
 */
export const shareText = (t: (key: 'text', values: { link: string }) => string, link: string) => t('text', { link });
/** WhatsApp's share address with the text only, never a phone number: the person picks the contact in WhatsApp. */
export const whatsAppUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** "Make a new link" for a waiting link request, or an emailed one whose link expired (AIV-P1-204, AIV-P2-163). */
export const reissueInput = z.object({ requestId: z.uuid() });
export type ReissueOutcome = Linked | { status: 'failed' };
/** "Send again" for a request whose email was not delivered (AIV-P1-170); `alreadySent`: nothing was undelivered. */
export type ResendOutcome = { status: 'sent' | 'alreadySent' | 'noEmail' | 'invalidEmail' | 'emailTaken' | 'failed' };
/** `email`: the address the recruiter corrected it to (AIV-P1-497); saved on the person only when the send goes through. */
export const resendInput = z.object({ requestId: z.uuid(), email: z.string().max(254).optional() });

/** One person's message in the preview. */
export type PreviewPerson = {
  requestId: string;
  name: string | null;
  message: string;
  /** Who wrote the message shown: the model, the template (the model did not), or a person's saved edit. */
  source: 'model' | 'template' | 'saved';
  /** How many claim sentences the request asks about. */
  competencies: number;
  /** The open claims the request names, as recorded, in its order. */
  claims: string[];
  /** The competencies it asks for work on, with nothing on file (AIV-P1-466). */
  asks: CompetencyAsk[];
  /** The CV links it asks for the work behind (AIV-P1-500), one item each, always included. */
  links: string[];
  /** The listed-profile item (AIV-P1-210): null when the request has none, false when the person left it out. */
  listedProfile: boolean | null;
  /** The request asks the candidate to prove the GitHub account (AIV-P2-111). */
  confirmLogin: boolean;
  /** The template's ask, quoting the claims as recorded, unless the model drafted the message; null then. */
  templateAsk: string | null;
};

export type SkippedOutcome = Exclude<OpenOutcome['status'], 'ready'>;

/** The preview's view model: one person from a profile, or several from a bulk selection. */
export type RequestPreviewView = {
  /** The job the request is for: "See what Sara will see" opens its preview of the upload page. */
  jobId: string;
  /**
   * `linkSent`: a request waiting whose link may be replaced; `reissue`: its "Make a new link" preview; `linked`: the new
   * link shown once; `shareLink`: a draft's link to copy or share, sent once the person confirms "I sent it".
   */
  status:
    | 'idle'
    | 'drafting'
    | 'ready'
    | 'nothing'
    | 'notAssessed'
    | 'alreadySent'
    | 'failed'
    | 'sent'
    | 'linkSent'
    | 'reissue'
    | 'linked'
    | 'shareLink';
  people: PreviewPerson[];
  /** Selected people the bulk preview leaves out, and why: "Not included: Arjun Menon (asked already)". */
  skipped: { name: string | null; outcome: SkippedOutcome }[];
  /**
   * Whether Credalent can email it: sending is switched on here (OUTBOUND, AIV-P1-165) and, for one person, an address
   * is on file. Off, the person sends the link themselves (AIV-P1-204, AIV-P2-163).
   */
  canSend: boolean;
  /** Why one person's request cannot be emailed (AIV-P1-286); null when it can, and in a bulk preview. */
  linkReason: LinkReason | null;
  /**
   * The link and the generic text to copy or share (`shareText`), with how the person chose to send it: shown with "I
   * sent it" for a draft, or once after "Make a new link"; else null.
   */
  link: { url: string; text: string; how: 'copy' | 'whatsapp' } | null;
  /** What the last copy did, for its "Copied" line; null before a copy. */
  copied: 'link' | 'failed' | null;
  /** The waiting request's status chip (`linkSent`); null otherwise. */
  requestState: RequestState | null;
  /** Why the last "Copy link" or "Share on WhatsApp" made no link; null before one, or when it did. */
  shareError: Exclude<PrepareOutcome['status'], 'prepared'> | null;
  /** "Follow up automatically" on the workspace's policy (`policy`): on unless the person unticks it. */
  followUp: boolean;
  /** "Reason, recorded in the audit log" (AIV-P1-517): Send waits for it. */
  reason: string;
  onReasonChange: (reason: string) => void;
  /** The workspace's follow-up policy, which the send stores (AIV-P1-107): the preview's reminder line states it. */
  policy: FollowUpPolicy;
  /** Why nothing was sent on the last try; null before one. */
  sendError: Exclude<SendOutcome['status'], 'sent' | 'linked'> | null;
  /** Who the last send was refused for (`noEmail`, AIV-P1-213), from the people shown; null when unknown. */
  refusedName: string | null;
  /** Whether the last edit was saved on its draft; null before any. */
  saved: boolean | null;
  /** Bumped on each opening, so the card starts fresh. */
  opened: number;
  onMessageChange: (requestId: string, message: string) => void;
  /** Saves an edited message on its draft. */
  onMessageBlur: (requestId: string) => void;
  /** Each request whose message is being drafted again, or still could not be (AIV-P1-783), by its id. */
  redraft: Readonly<Record<string, 'drafting' | 'failed'>>;
  /** "Try again" on the unedited template: resolves true once the drafted message is shown. Nothing is sent. */
  onTryAgain: (requestId: string) => Promise<boolean>;
  onFollowUpChange: (followUp: boolean) => void;
  /** Keeps or leaves out a request's listed-profile item. */
  onListedProfileChange: (requestId: string, included: boolean) => void;
  /** Sends every draft shown; rejects when nothing was sent, so the preview says so. */
  onSend: () => Promise<void>;
  /** Opens the "Make a new link" preview. */
  onReissuePreview: () => void;
  /** Replaces the link; rejects when nothing changed, so the preview says so. */
  onReissue: () => Promise<void>;
  /**
   * "Copy link" or "Share on WhatsApp" (AIV-P2-163): makes the draft's link and shows it with "I sent it"; "Copy link"
   * also copies the text. Rejects when no link was made, so the preview says so (`shareError`).
   */
  onShareLink: (how: 'copy' | 'whatsapp') => Promise<void>;
  /** "I sent it": sends the request by the link shown; rejects when nothing was sent, so the preview says so. */
  onSentIt: () => Promise<void>;
  /** Back from the link to the preview: nothing was sent, and the link opens nothing. */
  onBack: () => void;
  /** Copies the link's text (`shareText`). */
  onCopy: () => Promise<void>;
  onCancel: () => void;
  /**
   * One person's draft as a form (AIV-P2-163): each claim's or ask's wording as the upload page shows it, and the
   * recruiter's own questions; absent in a bulk preview.
   */
  form?: { items: RequestItemView[]; wording: WordingView; editor: QuestionEditorView; facts: FactsBlockView };
  /**
   * One person refused a draft about the work (`nothing` on file, or `notAssessed`: held, AIV-P2-160): "Ask your own
   * questions" opens a draft of only questions and practical facts instead (AIV-P2-163). Absent otherwise.
   */
  askOwn?: { name: string | null; onOpen: () => void };
};

/** The `evidenceRequests.message` strings, as the hook's translator gives them. */
export type MessageKey =
  | 'greeting'
  | 'greetingUnnamed'
  | 'ask'
  | 'askTemplate'
  | 'askListedProfile'
  | 'askLink'
  | 'askLogin'
  | 'askCompetencies'
  | 'askCompetency'
  | 'askQuestions'
  | 'numbered'
  | 'quoted'
  | 'close';
export type MessageText = (key: MessageKey, values?: Record<string, string | number>) => string;

/** "See what Sara will see": the upload page as the candidate will see it, in preview mode (AIV-P1-041). */
export const previewPath = (jobId: string, requestId: string) =>
  `/app/jobs/${jobId}/requests/${requestId}/preview` as const;

/** The person and role the message is for: only these, and the draft's own parts, reach it. */
export type Addressee = { name: string | null; jobTitle: string };

/**
 * The template's ask: the claims quoted as they were recorded, which is recruiter wording and may come from interview
 * notes. A message that still holds it is the unedited template, and is never sent (AIV-P1-039). Null with no claims
 * (a request for the listed profile only, AIV-P1-210): nothing is quoted.
 */
export const templateAsk = (t: MessageText, jobTitle: string, claims: string[]) =>
  claims.length === 0
    ? null
    : [
        t('askTemplate', { jobTitle, count: claims.length }),
        ...claims.map((text, i) => t('numbered', { n: i + 1, text: t('quoted', { text }) })),
      ].join('\n');

/**
 * True while a message still holds the template's ask: its sentence and every quoted claim, in any order and numbering,
 * since a re-approved rubric reorders them under a saved draft (AIV-P1-689). A person must rewrite it before sending:
 * edited means a change to the sentence or to a quoted claim; a new greeting, close or order alone is not an edit.
 */
export const sendsTemplateUnedited = (message: string, ask: string | null) =>
  ask !== null && ask.split('\n').every((line) => message.includes(line.replace(/^\(\d+\) /, '')));

// shortcut: the first word of the display name is taken as the first name ("Sara Al Qahtani" → "Sara"); store a
// preferred first name on the candidate if a pilot name reads wrong.
export const firstNameOf = (name: string | null) => name?.trim().split(/\s+/)[0] || null;

/**
 * The message the preview shows first: the saved one, or the house template around the model's phrases. With no
 * phrases (the template), each claim is quoted as it was recorded; with no claims it asks for a public repository (the
 * listed profile is the only item, AIV-P1-210). `list` joins words as the locale does.
 */
export function composeMessage(
  t: MessageText,
  list: (items: string[], type: 'conjunction' | 'disjunction') => string,
  { name, jobTitle }: Addressee,
  draft: DraftPreview,
): string {
  if (draft.saved !== null) return draft.saved;
  const firstName = firstNameOf(name);
  const greeting = firstName ? t('greeting', { firstName }) : t('greetingUnnamed');
  const numbered = (texts: string[]) => texts.map((text, i) => t('numbered', { n: i + 1, text }));
  const ask = draft.drafted
    ? t('ask', {
        jobTitle,
        asks: numbered(draft.drafted.phrases).join('\n'),
        examples: list(draft.drafted.examples, 'disjunction'),
      })
    : (templateAsk(t, jobTitle, draft.claims) ??
      (draft.listedProfile && draft.asks.length === 0 && draft.links.length === 0
        ? t('askListedProfile', { jobTitle })
        : null));
  // The competency asks, in the rubric's words: phrased by the template, never the model (AIV-P1-455).
  const competencies = draft.asks.length
    ? [
        t('askCompetencies', { jobTitle, count: draft.asks.length, after: ask ? 'yes' : 'no' }),
        ...draft.asks.map((a, i) =>
          t('numbered', {
            n: i + 1,
            text: t('askCompetency', { name: a.name ?? '', named: a.name ? 'yes' : 'no', expected: a.expected }),
          }),
        ),
      ].join('\n')
    : null;
  // Proof alone requires no file or link.
  const login = draft.confirmLogin ? t('askLogin') : null;
  // The CV link item (AIV-P1-500): named, never quoted, so the message and the email carry no address.
  const link = draft.links.length
    ? t('askLink', { jobTitle, count: draft.links.length, after: ask || competencies ? 'yes' : 'no' })
    : null;
  // Nothing about the work (AIV-P2-163): the recruiter's own questions and the practical facts, on the upload page.
  const questions = ask || competencies || link || login ? null : t('askQuestions', { jobTitle });
  return [greeting, ask, competencies, link, login, questions, ask || competencies || link ? t('close') : null]
    .filter((part) => part !== null)
    .join('\n\n');
}
