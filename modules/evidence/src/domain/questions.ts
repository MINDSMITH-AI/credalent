// A recruiter's own questions on an evidence request, and a work sample (AIV-P2-163): asked beside the competency items,
// answered on the upload page, shown on the profile under "You told us". Never evidence: an answer makes no source, is
// never mapped or sent to a model, and counts zero in every score (AGENTS.md 1.6). Pure.
import { z } from 'zod';

export const QUESTION_TYPES = [
  'short_text',
  'long_text',
  'single_choice',
  'multiple_choice',
  'number',
  'yes_no',
  'file',
  'link',
  'work_sample',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** The questions that take one of the recruiter's options. */
export const CHOICE_TYPES: readonly QuestionType[] = ['single_choice', 'multiple_choice'];
/** The questions a clean file of the files module may answer. */
export const FILE_TYPES: readonly QuestionType[] = ['file', 'work_sample'];

export const MAX_QUESTIONS = 15;
export const LABEL_MAX = 200;
export const HELP_MAX = 500;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 10;
export const OPTION_MAX = 80;
export const WORK_TITLE_MAX = 120;
export const WORK_TASK_MAX = 1500;
/** The suggested times a work sample may state: short and about this job, never unpaid production work. */
export const WORK_MINUTES = [15, 30, 45] as const;
/** The live task's AI-use policies (AIV-P2-055). */
export const AI_POLICIES = ['allowed_with_disclosure', 'not_allowed'] as const;
export type AiPolicy = (typeof AI_POLICIES)[number];
/** The longest text answer per type; a work sample answer is the longest. */
export const ANSWER_MAX = { short_text: 200, long_text: 5000, work_sample: 20_000 } as const;
export const DISCLOSURE_MAX = 2000;
/** The longest wording a person gives a competency item on a draft. */
export const WORDING_MAX = 500;

/**
 * The parts of the request form's "Practical facts" block (AIV-P2-163): which facts the recruiter asks for, never a
 * value. The candidate's answers go to intake's practical facts as her own when she sends; the evidence module never
 * holds them, so they are never evidence, never mapped and never sent to a model (facts-not-ranking).
 */
export const FACT_ASKS = ['salary', 'notice', 'rightToWork', 'location', 'shifts'] as const;
export type FactAsk = (typeof FACT_ASKS)[number];
/** Any of FACT_ASKS, once each in that order, so the same choice is never a change; none removes the block. */
export const factAsksSchema = z
  .array(z.enum(FACT_ASKS))
  .max(FACT_ASKS.length)
  .transform((chosen) => FACT_ASKS.filter((a) => chosen.includes(a)));

/** One question as stored and shown. `options` is empty unless a choice; the work-sample fields are null unless one. */
export type RequestQuestion = {
  id: string;
  type: QuestionType;
  /** The question; a work sample's title. */
  label: string;
  help: string | null;
  required: boolean;
  options: string[];
  /** The approved rubric's competency a work sample is for. */
  competencyId: string | null;
  task: string | null;
  minutes: (typeof WORK_MINUTES)[number] | null;
  aiPolicy: AiPolicy | null;
};

// '' is how a form holds "none".
const blank = (value: unknown) => (value === '' || value === undefined ? null : value);
const orNull = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.nullable());

/**
 * One question from the recruiter's editor (the form's values or a stored question), checked and normalised: fields
 * another type does not use are dropped, so a changed type keeps nothing of the old one. Issue messages are codes the
 * web app turns into copy; none repeats a value (AGENTS.md 1.2).
 */
export const questionSchema = z
  .strictObject({
    id: z.uuid(),
    type: z.enum(QUESTION_TYPES, 'type'),
    label: z.string().trim().min(1, 'label_required').max(LABEL_MAX, 'label_max'),
    help: orNull(
      z
        .string()
        .trim()
        .max(HELP_MAX, 'help_max')
        .transform((v) => v || null),
    ),
    required: z.boolean(),
    // Checked in full only for a choice (below): another type's leftover options are dropped, blanks included.
    options: z.array(z.string().trim().max(OPTION_MAX, 'option_max')).max(OPTIONS_MAX, 'options_max'),
    competencyId: orNull(z.uuid('competency')),
    task: orNull(z.string().trim().max(WORK_TASK_MAX, 'task_max')),
    minutes: orNull(z.coerce.number().pipe(z.literal(WORK_MINUTES, 'minutes'))),
    aiPolicy: orNull(z.enum(AI_POLICIES, 'ai_policy')),
  })
  .superRefine((q, ctx) => {
    const issue = (message: string, ...path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
    if (CHOICE_TYPES.includes(q.type)) {
      q.options.forEach((option, i) => option || issue('option_required', 'options', i));
      if (q.options.length < OPTIONS_MIN) issue('options_min', 'options');
      if (new Set(q.options).size !== q.options.length) issue('options_unique', 'options');
    }
    if (q.type !== 'work_sample') return;
    if (q.label.length > WORK_TITLE_MAX) issue('title_max', 'label');
    if (!q.competencyId) issue('competency', 'competencyId');
    if (!q.task) issue('task_required', 'task');
    if (q.minutes === null) issue('minutes', 'minutes');
    if (!q.aiPolicy) issue('ai_policy', 'aiPolicy');
  })
  .transform((q): RequestQuestion => {
    const work = q.type === 'work_sample';
    return {
      ...q,
      help: work ? null : q.help,
      options: CHOICE_TYPES.includes(q.type) ? q.options : [],
      competencyId: work ? q.competencyId : null,
      task: work ? q.task || null : null,
      minutes: work ? q.minutes : null,
      aiPolicy: work ? q.aiPolicy : null,
    };
  });

/** A draft's whole list of questions, in the order the candidate sees them. */
export const questionsSchema = z
  .array(questionSchema)
  .max(MAX_QUESTIONS, 'questions_max')
  .refine((list) => new Set(list.map((q) => q.id)).size === list.length, 'question_ids');

/** A person's wording for one competency item on a draft: what the upload page shows in place of the item's text. */
export const wordingSchema = z.string().trim().min(1, 'wording_required').max(WORDING_MAX, 'wording_max');

/**
 * The candidate's answer to one question, kept against the request as a draft until it is sent. A work sample takes
 * text or a file, the AI-use disclosure, or "I cannot do this" (`declined`), which costs nothing.
 */
export type QuestionAnswer = {
  questionId: string;
  text: string | null;
  number: number | null;
  yes: boolean | null;
  choices: string[] | null;
  fileId: string | null;
  link: string | null;
  declined: boolean;
  aiUse: string | null;
};

const trimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .default(null);

/** The answers' shape as the upload page sends them, validated again on the server (AGENTS.md 3.7). */
export const questionAnswerSchema = z.strictObject({
  questionId: z.uuid(),
  text: trimmed(ANSWER_MAX.work_sample),
  number: z.number().finite().nullable().default(null),
  yes: z.boolean().nullable().default(null),
  choices: z
    .array(z.string().max(OPTION_MAX))
    .max(OPTIONS_MAX)
    .nullable()
    .default(null)
    .transform((c) => (c?.length ? c : null)),
  fileId: z.uuid().nullable().default(null),
  link: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable()
    .default(null),
  declined: z.boolean().default(false),
  aiUse: trimmed(DISCLOSURE_MAX),
});

/** True when the answer gives anything at all, or declines. */
export const hasAnswer = (a: QuestionAnswer) =>
  a.declined ||
  a.text !== null ||
  a.number !== null ||
  a.yes !== null ||
  (a.choices?.length ?? 0) > 0 ||
  a.fileId !== null ||
  a.link !== null ||
  a.aiUse !== null;

/** True when the answer fits its question: only the fields its type takes, within its limits. */
function fits(q: RequestQuestion, a: QuestionAnswer): boolean {
  if (a.declined)
    // "I cannot do this" is a work sample's, and says nothing else.
    return (
      q.type === 'work_sample' &&
      a.text === null &&
      a.fileId === null &&
      a.aiUse === null &&
      a.number === null &&
      a.yes === null &&
      a.choices === null &&
      a.link === null
    );
  const textMax =
    q.type === 'short_text' || q.type === 'long_text' || q.type === 'work_sample' ? ANSWER_MAX[q.type] : 0;
  const choice = CHOICE_TYPES.includes(q.type);
  const choices = a.choices ?? [];
  return (
    (a.text === null || a.text.length <= textMax) &&
    (a.number === null || q.type === 'number') &&
    (a.yes === null || q.type === 'yes_no') &&
    (a.choices === null ||
      (choice &&
        choices.every((c) => q.options.includes(c)) &&
        new Set(choices).size === choices.length &&
        (q.type === 'multiple_choice' || choices.length <= 1))) &&
    (a.fileId === null || FILE_TYPES.includes(q.type)) &&
    (a.link === null || q.type === 'link') &&
    (a.aiUse === null || q.aiPolicy === 'allowed_with_disclosure')
  );
}

/** The answers if each names one of the questions once, gives something, and fits it; null otherwise. */
export function questionAnswersFor(
  questions: readonly RequestQuestion[],
  answers: readonly QuestionAnswer[],
): QuestionAnswer[] | null {
  const seen = new Set<string>();
  for (const a of answers) {
    const q = questions.find((question) => question.id === a.questionId);
    if (!q || seen.has(a.questionId) || !hasAnswer(a) || !fits(q, a)) return null;
    seen.add(a.questionId);
  }
  return [...answers];
}

/** What answers a question for "required": a value of its type, or "I cannot do this" for a work sample. */
const answers = (q: RequestQuestion, a: QuestionAnswer) =>
  a.declined ||
  (q.type === 'number'
    ? a.number !== null
    : q.type === 'yes_no'
      ? a.yes !== null
      : CHOICE_TYPES.includes(q.type)
        ? (a.choices?.length ?? 0) > 0
        : q.type === 'file'
          ? a.fileId !== null
          : q.type === 'link'
            ? a.link !== null
            : q.type === 'work_sample'
              ? a.text !== null || a.fileId !== null
              : a.text !== null);

/** Ready to send: every required question is answered. */
export const requiredAnswered = (questions: readonly RequestQuestion[], given: readonly QuestionAnswer[]) =>
  questions.every((q) => !q.required || given.some((a) => a.questionId === q.id && answers(q, a)));
