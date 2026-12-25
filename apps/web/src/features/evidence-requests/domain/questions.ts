import type { AsksFor } from '@credalent/evidence';
import type { QuestionType, RequestQuestion } from '@credalent/evidence';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { z } from 'zod';

// AIV-P2-163: the recruiter's own questions, work sample and item wording on an evidence request draft. Pure.

export {
  MAX_QUESTIONS,
  OPTIONS_MAX,
  QUESTION_TYPES,
  questionSchema,
  WORK_MINUTES,
  AI_POLICIES,
  LABEL_MAX,
  HELP_MAX,
  OPTION_MAX,
  WORK_TITLE_MAX,
  WORK_TASK_MAX,
  WORDING_MAX,
} from '@credalent/evidence';

/** One question as the editor's form holds it: every control a string, a work sample's minutes too. */
export type QuestionDraft = {
  id: string;
  type: QuestionType;
  label: string;
  help: string;
  required: boolean;
  options: string[];
  competencyId: string;
  task: string;
  minutes: string;
  aiPolicy: string;
};

/** A new question: a short text, optional, with two empty options ready should it become a choice. */
export const newDraft = (id: string): QuestionDraft => ({
  id,
  type: 'short_text',
  label: '',
  help: '',
  required: false,
  options: ['', ''],
  competencyId: '',
  task: '',
  minutes: '30',
  aiPolicy: 'allowed_with_disclosure',
});

/** A saved question back in the form, to edit. */
export const toDraft = (q: RequestQuestion): QuestionDraft => ({
  id: q.id,
  type: q.type,
  label: q.label,
  help: q.help ?? '',
  required: q.required,
  options: q.options.length ? q.options : ['', ''],
  competencyId: q.competencyId ?? '',
  task: q.task ?? '',
  minutes: String(q.minutes ?? 30),
  aiPolicy: q.aiPolicy ?? 'allowed_with_disclosure',
});

/** The list after one question is saved: replaced where it was, or added last. */
export const withQuestion = (list: readonly RequestQuestion[], q: RequestQuestion) =>
  list.some((x) => x.id === q.id) ? list.map((x) => (x.id === q.id ? q : x)) : [...list, q];

/** The list with one question moved up (-1) or down (1); unchanged at either end. */
export function moved(list: readonly RequestQuestion[], id: string, by: -1 | 1): RequestQuestion[] {
  const at = list.findIndex((q) => q.id === id);
  const to = at + by;
  if (at === -1 || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[at], next[to]] = [next[to] as RequestQuestion, next[at] as RequestQuestion];
  return next;
}

/** The codes the server refuses a list with; each is an `evidenceRequests.form.questions.errors` key. */
export const QUESTION_ERRORS = [
  'questions_max',
  'question_ids',
  'type',
  'label_required',
  'label_max',
  'help_max',
  'option_required',
  'option_max',
  'options_max',
  'options_min',
  'options_unique',
  'competency',
  'task_required',
  'task_max',
  'minutes',
  'ai_policy',
  'title_max',
  'not_on_rubric',
  'alreadySent',
  'failed',
] as const;
export type QuestionError = (typeof QUESTION_ERRORS)[number];
/** An issue message as one of the codes; anything else reads as "That did not go through". */
export const questionError = (code: string | undefined): QuestionError =>
  (QUESTION_ERRORS as readonly string[]).includes(code ?? '') ? (code as QuestionError) : 'failed';

export const saveQuestionsInput = z.object({ requestId: z.uuid(), questions: z.array(z.unknown()).max(50) });
export type SaveQuestionsOutcome = { ok: true; questions: RequestQuestion[] } | { ok: false; error: QuestionError };

export const saveWordingInput = z.object({
  requestId: z.uuid(),
  competencyId: z.uuid(),
  wording: z.string().max(2000),
});
export type WordingError = 'wording' | 'alreadySent' | 'failed';
/** "Ask to see" on one claim or ask (AIV-P1-561); '' is any work. */
export const saveAskInput = z.object({
  requestId: z.uuid(),
  competencyId: z.uuid(),
  asksFor: z.enum(['take_home', 'test_result', 'portfolio', 'certificate']).nullable(),
});
export type SaveAskOutcome = { ok: true } | { ok: false; error: WordingError };
export type SaveWordingOutcome = { ok: true; wording: string } | { ok: false; error: WordingError };

/** The one-question form's view model (React Hook Form). */
export type QuestionFormView = {
  register: UseFormRegister<QuestionDraft>;
  errors: FieldErrors<QuestionDraft>;
  type: QuestionType;
  options: string[];
  minutes: string;
  aiPolicy: string;
  onAddOption: () => void;
  onRemoveOption: (index: number) => void;
  onMinutes: (minutes: string) => void;
  onAiPolicy: (policy: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

/** The questions editor of one person's preview. */
export type QuestionEditorView = {
  questions: RequestQuestion[];
  competencies: { id: string; name: string }[];
  /** The question being written: its id, a new one's included; null while none is. */
  editing: string | null;
  /** Whether `editing` is a question not yet on the list. */
  adding: boolean;
  form: QuestionFormView;
  /** The last save: done, refused with a code, or in flight; null before one. */
  status: 'saving' | 'saved' | QuestionError | null;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
};

/** Rewording one claim or ask on the draft (AIV-P2-163). */
export type WordingView = {
  /** The item's key while its wording is being written; else null. */
  editing: string | null;
  draft: string;
  status: 'saving' | 'saved' | WordingError | null;
  onEdit: (key: string, text: string) => void;
  onChange: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Saves what the item is asked to be shown with, at once (AIV-P1-561). */
  onAskFor: (key: string, asksFor: AsksFor | null) => void;
};
