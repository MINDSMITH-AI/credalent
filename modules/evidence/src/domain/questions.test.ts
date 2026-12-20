import { describe, expect, it } from 'vitest';
import {
  questionAnswersFor,
  questionSchema,
  questionsSchema,
  requiredAnswered,
  wordingSchema,
  type QuestionAnswer,
  type RequestQuestion,
} from './questions.ts';

// AIV-P2-163: the recruiter's questions and work sample, and the candidate's answers to them.

const ID = '0190d4a2-0000-7000-8000-0000000a0001';
const LLM = '0190d4a2-0000-7000-8000-0000000c0e01';
const form = {
  id: ID,
  type: 'short_text',
  label: 'Which Gulf Arabic dialects have you evaluated?',
  help: '',
  required: true,
  options: [],
  competencyId: '',
  task: '',
  minutes: '',
  aiPolicy: '',
};
const workSample = {
  ...form,
  type: 'work_sample',
  label: 'Design an eval for a merchant assistant',
  competencyId: LLM,
  task: 'Write the first ten cases and how you would score them.',
  minutes: '30',
  aiPolicy: 'allowed_with_disclosure',
};
const list = (n: number) => Array.from({ length: n }, (_, i) => ({ ...form, id: crypto.randomUUID(), label: `Q${i}` }));
const messages = (input: unknown) => questionSchema.safeParse(input).error?.issues.map((i) => i.message) ?? [];

describe('questionSchema', () => {
  it('reads the form: blank fields are none, and a short text keeps no work-sample field', () => {
    expect(questionSchema.parse(form)).toEqual({
      id: ID,
      type: 'short_text',
      label: 'Which Gulf Arabic dialects have you evaluated?',
      help: null,
      required: true,
      options: [],
      competencyId: null,
      task: null,
      minutes: null,
      aiPolicy: null,
    });
  });

  it('a work sample keeps its competency, task, 30 minutes and AI-use policy, and no help line', () => {
    expect(questionSchema.parse({ ...workSample, help: 'dropped' })).toMatchObject({
      competencyId: LLM,
      task: 'Write the first ten cases and how you would score them.',
      minutes: 30,
      aiPolicy: 'allowed_with_disclosure',
      help: null,
    });
  });

  it("another type's blank options are dropped, not refused (the form keeps two ready)", () => {
    expect(questionSchema.parse({ ...form, options: ['', ''] }).options).toEqual([]);
  });

  it('a type changed away from a choice or a work sample drops what only that type used', () => {
    expect(questionSchema.parse({ ...workSample, type: 'long_text', options: ['a', 'b'] })).toMatchObject({
      options: [],
      competencyId: null,
      task: null,
      minutes: null,
      aiPolicy: null,
    });
  });

  it.each([
    ['a single choice with one option', { ...form, type: 'single_choice', options: ['Yes'] }, 'options_min'],
    ['eleven options', { ...form, type: 'multiple_choice', options: [...'abcdefghijk'] }, 'options_max'],
    ['an option of 81 characters', { ...form, type: 'single_choice', options: ['a', 'b'.repeat(81)] }, 'option_max'],
    ['the same option twice', { ...form, type: 'single_choice', options: ['a', 'a'] }, 'options_unique'],
    ['a blank option on a choice', { ...form, type: 'single_choice', options: ['a', ' '] }, 'option_required'],
    ['a work sample of 60 minutes', { ...workSample, minutes: '60' }, 'minutes'],
    ['a work sample with no task', { ...workSample, task: '  ' }, 'task_required'],
    ['a work sample title of 121 characters', { ...workSample, label: 'x'.repeat(121) }, 'title_max'],
    ['a work sample with no competency', { ...workSample, competencyId: '' }, 'competency'],
    ['a task of 1,501 characters', { ...workSample, task: 'x'.repeat(1501) }, 'task_max'],
    ['a question of 201 characters', { ...form, label: 'x'.repeat(201) }, 'label_max'],
    ['an empty question', { ...form, label: ' ' }, 'label_required'],
    ['help of 501 characters', { ...form, help: 'x'.repeat(501) }, 'help_max'],
    ['an AI-use policy not on the list', { ...workSample, aiPolicy: 'anything' }, 'ai_policy'],
  ])('refuses %s, naming the rule and never the value', (_, input, code) => {
    expect(messages(input)).toContain(code);
  });

  it('a 16th question is refused: a request holds at most 15', () => {
    expect(questionsSchema.safeParse(list(15)).success).toBe(true);
    expect(questionsSchema.safeParse(list(16)).error?.issues.map((i) => i.message)).toEqual(['questions_max']);
  });

  it('two questions with one id are refused', () => {
    expect(questionsSchema.safeParse([form, form]).error?.issues.map((i) => i.message)).toEqual(['question_ids']);
  });

  it('item wording is trimmed, 1 to 500 characters', () => {
    expect(wordingSchema.parse('  A link to the eval set.  ')).toBe('A link to the eval set.');
    expect(wordingSchema.safeParse(' ').success).toBe(false);
    expect(wordingSchema.safeParse('x'.repeat(501)).success).toBe(false);
  });
});

const question = (over: Partial<RequestQuestion>): RequestQuestion => ({
  id: crypto.randomUUID(),
  type: 'short_text',
  label: 'A question',
  help: null,
  required: false,
  options: [],
  competencyId: null,
  task: null,
  minutes: null,
  aiPolicy: null,
  ...over,
});
const answer = (questionId: string, over: Partial<QuestionAnswer>): QuestionAnswer => ({
  questionId,
  text: null,
  number: null,
  yes: null,
  choices: null,
  fileId: null,
  link: null,
  declined: false,
  aiUse: null,
  ...over,
});
const FILE = '0190d4a2-0000-7000-8000-0000000f0001';

describe('questionAnswersFor', () => {
  const short = question({ type: 'short_text' });
  const single = question({ type: 'single_choice', options: ['January', 'February'] });
  const multiple = question({ type: 'multiple_choice', options: ['Gulf', 'Levantine', 'Egyptian'] });
  const work = question({ type: 'work_sample', competencyId: LLM, task: 'T', minutes: 30, aiPolicy: 'not_allowed' });
  const disclosed = question({ ...work, id: crypto.randomUUID(), aiPolicy: 'allowed_with_disclosure' });
  const all = [short, single, multiple, work, disclosed, question({ type: 'number' }), question({ type: 'yes_no' })];

  it('keeps answers that fit their questions', () => {
    const given = [
      answer(short.id, { text: 'Gulf and Levantine' }),
      answer(single.id, { choices: ['January'] }),
      answer(multiple.id, { choices: ['Gulf', 'Egyptian'] }),
      answer(work.id, { declined: true }),
      answer(disclosed.id, { fileId: FILE, aiUse: 'Drafted the cases with an assistant.' }),
    ];
    expect(questionAnswersFor(all, given)).toEqual(given);
  });

  it.each([
    ['a question not on the request', answer(crypto.randomUUID(), { text: 'x' })],
    ['a short answer of 201 characters', answer(short.id, { text: 'x'.repeat(201) })],
    ['two choices on a single choice', answer(single.id, { choices: ['January', 'February'] })],
    ['a choice not offered', answer(single.id, { choices: ['March'] })],
    ['a number on a text question', answer(short.id, { number: 3 })],
    ['a file on a text question', answer(short.id, { fileId: FILE })],
    ['"I cannot do this" on a text question', answer(short.id, { declined: true })],
    ['"I cannot do this" with an answer', answer(work.id, { declined: true, text: 'x' })],
    ['an AI-use disclosure where AI use is not allowed', answer(work.id, { text: 'x', aiUse: 'Used it.' })],
    ['an empty answer', answer(short.id, {})],
  ])('refuses %s', (_, given) => {
    expect(questionAnswersFor(all, [given])).toBeNull();
  });

  it('refuses one question answered twice', () => {
    expect(questionAnswersFor(all, [answer(short.id, { text: 'a' }), answer(short.id, { text: 'b' })])).toBeNull();
  });
});

describe('requiredAnswered', () => {
  const required = question({ required: true });
  const optional = question({ type: 'yes_no' });
  const work = question({ type: 'work_sample', required: true, competencyId: LLM, task: 'T', minutes: 15 });

  it('waits for every required question, and an optional one may stay empty', () => {
    expect(requiredAnswered([required, optional], [])).toBe(false);
    expect(requiredAnswered([required, optional], [answer(required.id, { text: 'Gulf' })])).toBe(true);
  });

  it('"I cannot do this" answers a required work sample: declining costs nothing', () => {
    expect(requiredAnswered([work], [answer(work.id, { declined: true })])).toBe(true);
    expect(requiredAnswered([work], [answer(work.id, { aiUse: 'none' })])).toBe(false);
  });
});
