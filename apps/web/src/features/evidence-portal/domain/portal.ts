import {
  hasAnswer,
  MAX_QUESTIONS,
  questionAnswerSchema,
  requiredAnswered,
  type FactAsk,
  type PortalAnswer,
  type PortalView,
  type QuestionAnswer,
} from '@credalent/evidence';
import { practicalFactsSchema, type FactField, type PracticalFacts } from '@credalent/intake';
import type { DetailsErrors, FactsDraft } from '@/features/candidate-apply/domain/practicalDetails.ts';
import { UPLOAD_LIMITS } from '@credalent/files';
import { z } from 'zod';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import type { DirectUpload } from '@/features/files/domain/files.ts';

// The candidate upload portal (AIV-P1-041), at /r/[token]. Pure.

/** The one title style of every portal page (upload, pick a time, join, live task, delete my data). */
export const portalTitle = 'font-display text-hero font-bold text-balance';
/** The same title shown inside the recruiter app (a preview under the job's H1): a 20 px section heading (AIV-P1-694). */
export const portalTitleInApp = 'font-display text-section text-balance';

/** The longest note per item (AIV-P1-286): the evidence module's NOTE_MAX, which this client code cannot import. */
export const NOTE_MAX = 2000;

/** The link's token as `sendRequest` makes it: 32 random bytes, base64url. Anything else opens nothing. */
export const portalToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const answer = z.strictObject({
  competencyId: z.uuid(),
  link: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable(),
  fileId: z.uuid().nullable(),
  interview: z.boolean(),
  /** A short note on how they did it (AIV-P1-286): trimmed; blank is none. */
  note: z
    .string()
    .trim()
    .max(NOTE_MAX)
    .transform((note) => note || null)
    .nullable()
    .default(null),
});

/** "Send to the hiring team" (`send`) or "Save and finish later", validated again on the server (AGENTS.md 3.7). */
export const saveInput = z.strictObject({
  token: portalToken,
  answers: z.array(answer).max(20),
  /** The answers to the recruiter's own questions (AIV-P2-163). */
  questions: z.array(questionAnswerSchema).max(MAX_QUESTIONS).default([]),
  /** The "Practical facts" block's answers (AIV-P2-163): written as hers only with `send`, only the parts asked. */
  facts: practicalFactsSchema.optional(),
  send: z.boolean(),
});

/** Each part of the "Practical facts" block and the facts it asks (AIV-P2-163). */
const ASKED: Record<FactAsk, FactField[]> = {
  salary: ['salary', 'negotiable'],
  notice: ['noticeDays'],
  rightToWork: ['rightToWork'],
  location: ['location', 'canWorkFromJobLocation'],
  shifts: ['shifts'],
};

/** The facts with every field the request did not ask left not given, so only what it asked can be written. */
export const onlyAsked = (facts: PracticalFacts, asks: readonly FactAsk[]): PracticalFacts => {
  const asked = new Set(asks.flatMap((a) => ASKED[a]));
  return Object.fromEntries(
    Object.entries(facts).map(([field, value]) => [
      field,
      asked.has(field as FactField) ? value : field === 'shifts' ? [] : null,
    ]),
  ) as PracticalFacts;
};

/** The same answers to one of the signed-in candidate's own requests (AIV-P3-013): its id stands where the token does. */
export const accountSaveInput = saveInput.extend({ token: z.uuid() });

/** A send from an emailed link with "link it to my account" ticked (AIV-P3-013): never without the tick. */
export const linkingSaveInput = saveInput.extend({ send: z.literal(true), linkConsent: z.literal(true) });

/** The portal's own upload limit message: "Files can be up to 20 MB." */
export const PORTAL_MAX_BYTES = UPLOAD_LIMITS.portal.maxBytes;

/**
 * Files one link may upload: 2 per item and per file or work-sample question (AIV-P2-163), pooled across the request,
 * so a link cannot fill storage; a file replaced still counts.
 */
export const PORTAL_FILES_PER_ITEM = 2;

/**
 * `linkCode` and `linkRefused` (AIV-P1-409): sent, but not linked to the signed-in account, whose email is not on file; a
 * code went to the address on file, or none could be sent.
 */
export type SaveResult =
  'saved' | 'sent' | 'linkCode' | 'linkRefused' | 'answered' | 'incomplete' | 'invalid' | 'gone' | 'limited' | 'failed';

/** "Delete what I sent" (AIV-P1-042), and where it is in the browser. */
export type DeleteResult = 'deleted' | 'gone' | 'limited' | 'failed';
export type DeletePhase = 'idle' | 'confirming' | 'deleting' | DeleteResult;

/** The answered page's view model: one deletion request, confirmed before it is made. */
export type SentModel = {
  phase: DeletePhase;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
};

export type PortalLoad =
  | {
      status: 'open';
      page: PortalView;
      /** The link's own workspace's branding (AIV-P2-079); null shows Credalent's, as a dead link does. */
      branding: BrandingView | null;
    }
  | { status: 'gone' | 'limited' };

/** One item's fields in the browser. */
export type ItemState = {
  link: string;
  note: string;
  interview: boolean;
  /** The uploaded file once it is clean, or one saved earlier. */
  fileId: string | null;
  upload: DirectUpload;
  /** Over 20 MB: refused before anything is uploaded. */
  tooLarge: boolean;
};

/** One question's fields in the browser (AIV-P2-163). `number` is the field's text. */
export type QuestionState = {
  text: string;
  number: string;
  yes: boolean | null;
  choices: string[];
  link: string;
  declined: boolean;
  aiUse: string;
  fileId: string | null;
  upload: DirectUpload;
  tooLarge: boolean;
};

/**
 * `questionsMissing`: a required question is unanswered, said before anything is sent; `factsInvalid`: a practical fact
 * breaks its rule (AIV-P2-163), named at its field.
 */
export type Phase = 'editing' | 'saving' | 'sending' | 'questionsMissing' | 'factsInvalid' | SaveResult;

/** What still blocks a send (AIV-P2-165), by id: the items with nothing given and the required questions unanswered. */
export type Missing = { items: string[]; questions: string[] };
export const NOTHING_MISSING: Missing = { items: [], questions: [] };

/** The portal's view model: answering a link (`preview` false), or a recruiter's preview, which submits nothing. */
export type PortalModel = {
  preview: boolean;
  /** False until the page runs in the browser: until then nothing can be typed, so nothing typed is lost. */
  ready: boolean;
  /** Opened from My applications (AIV-P3-013): the page sits inside the candidate site. */
  account: boolean;
  /** "Link it to my account", offered to a signed-in candidate on an emailed link (AIV-P3-013); null when it is not. */
  linkConsent: boolean | null;
  onLinkConsent: (agreed: boolean) => void;
  items: Record<string, ItemState>;
  questions: Record<string, QuestionState>;
  /** "Leave without saving?" (AIV-P1-777): open while a click away waits for her answer. */
  guard: { asking: boolean; onKeepEditing: () => void; onDiscard: () => void };
  onQuestion: (questionId: string, patch: Partial<QuestionState>) => void;
  onQuestionFile: (questionId: string, file: File) => void;
  /** The "Practical facts" block as typed (AIV-P2-163), and each refused field's message key. */
  facts: FactsDraft;
  factsErrors: DetailsErrors;
  onFacts: (facts: FactsDraft) => void;
  phase: Phase;
  /** Marked at their fields once a send found them missing, and cleared as each is given (WCAG 3.3.1, AIV-P2-165). */
  missing: Missing;
  /** The form, so a refused send can move focus to its first invalid field. */
  formRef: { current: HTMLFormElement | null };
  accept: string;
  /** "I have nothing to add for the other 7" (AIV-P1-783): how many it would decline, and how many it just did. */
  rest: { open: number; declined: number; onDecline: () => void };
  onLink: (competencyId: string, link: string) => void;
  onInterview: (competencyId: string, interview: boolean) => void;
  onNote: (competencyId: string, note: string) => void;
  onFile: (competencyId: string, file: File) => void;
  login: string | null;
  proofMessage: 'cancelled' | 'failed' | 'unavailable' | null;
  onProve: () => void;
  onSave: () => void;
  onSend: () => void;
};

/** The fields as the saved answers left them. */
export const initialItems = (page: PortalView): Record<string, ItemState> =>
  Object.fromEntries(
    page.items.map(({ competencyId }) => {
      const saved = page.answers.find((a) => a.competencyId === competencyId);
      return [
        competencyId,
        {
          link: saved?.link ?? '',
          note: saved?.note ?? '',
          interview: saved?.interview ?? false,
          fileId: saved?.fileId ?? null,
          upload: { phase: 'idle' },
          tooLarge: false,
        },
      ];
    }),
  );

/** The answers to save: one per item that has anything, an empty link as none. */
export const answersOf = (items: Record<string, ItemState>): PortalAnswer[] =>
  Object.entries(items)
    .map(([competencyId, s]) => ({
      competencyId,
      link: s.link.trim() || null,
      fileId: s.fileId,
      interview: s.interview,
      note: s.note.trim() || null,
    }))
    .filter((a) => a.link !== null || a.fileId !== null || a.interview || a.note !== null);

/**
 * What still blocks a send, as the server's `incomplete` checks it (`answeredAll`, `requiredAnswered`): an item needs a
 * link, a file, a note or the interview choice; a required question needs a value of its type or "I cannot do this".
 */
export function missingOf(
  page: Pick<PortalView, 'items' | 'questions'>,
  items: Record<string, ItemState>,
  questions: Record<string, QuestionState>,
): Missing {
  const answered = new Set(answersOf(items).map((a) => a.competencyId));
  const given = questionAnswersOf(questions);
  return {
    items: page.items.map((i) => i.competencyId).filter((id) => !answered.has(id)),
    questions: page.questions.filter((q) => !requiredAnswered([q], given)).map((q) => q.id),
  };
}

const idle = (field?: { upload: DirectUpload }) =>
  field?.upload.phase !== 'uploading' && field?.upload.phase !== 'checking';

/**
 * What "I have nothing to add" declines at once (AIV-P1-783): each item with nothing given ("I cannot share this") and
 * each required work sample left empty ("I cannot do this"). An item whose file is still on its way is not empty, and
 * the recruiter's other required questions have no such answer.
 */
export function openRest(
  page: Pick<PortalView, 'items' | 'questions'>,
  items: Record<string, ItemState>,
  questions: Record<string, QuestionState>,
): Missing {
  const missing = missingOf(page, items, questions);
  const work = new Set(page.questions.filter((q) => q.type === 'work_sample').map((q) => q.id));
  return {
    items: missing.items.filter((id) => idle(items[id])),
    questions: missing.questions.filter((id) => work.has(id) && idle(questions[id])),
  };
}

/** The questions' fields as the saved answers left them (AIV-P2-163). */
export const initialQuestions = (page: PortalView): Record<string, QuestionState> =>
  Object.fromEntries(
    page.questions.map(({ id }) => {
      const saved = page.questionAnswers.find((a) => a.questionId === id);
      return [
        id,
        {
          text: saved?.text ?? '',
          number: saved?.number === null || saved?.number === undefined ? '' : String(saved.number),
          yes: saved?.yes ?? null,
          choices: saved?.choices ?? [],
          link: saved?.link ?? '',
          declined: saved?.declined ?? false,
          aiUse: saved?.aiUse ?? '',
          fileId: saved?.fileId ?? null,
          upload: { phase: 'idle' },
          tooLarge: false,
        },
      ];
    }),
  );

/**
 * The question answers to save: one per question that has anything; "I cannot do this" alone, with nothing else. A
 * number field that does not read as a number is sent as none.
 */
export const questionAnswersOf = (questions: Record<string, QuestionState>): QuestionAnswer[] =>
  Object.entries(questions).flatMap(([questionId, s]): QuestionAnswer[] => {
    const number = s.number.trim() === '' ? null : Number(s.number);
    const built: QuestionAnswer = s.declined
      ? {
          questionId,
          text: null,
          number: null,
          yes: null,
          choices: null,
          fileId: null,
          link: null,
          declined: true,
          aiUse: null,
        }
      : {
          questionId,
          text: s.text.trim() || null,
          number: number !== null && Number.isFinite(number) ? number : null,
          yes: s.yes,
          choices: s.choices.length ? s.choices : null,
          fileId: s.fileId,
          link: s.link.trim() || null,
          declined: false,
          aiUse: s.aiUse.trim() || null,
        };
    return hasAnswer(built) ? [built] : [];
  });
