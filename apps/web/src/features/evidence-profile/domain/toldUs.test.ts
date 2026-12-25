import type { QuestionAnswer, RequestQuestion } from '@credalent/evidence';
import { RATINGS } from '@credalent/assessment';
import { REVIEW_RATINGS } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { toldUsRows } from './toldUs.ts';

const q = (over: Partial<RequestQuestion>): RequestQuestion => ({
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
const a = (questionId: string, over: Partial<QuestionAnswer>): QuestionAnswer => ({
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

it("a review's ratings are the scorecard's (AIV-P2-114)", () => {
  expect(REVIEW_RATINGS).toEqual(RATINGS);
});

describe('toldUsRows', () => {
  it('says each answer by kind, and gives the file route for a file only when the module gave its id', () => {
    const text = q({});
    const file = q({ type: 'file' });
    const work = q({
      type: 'work_sample',
      competencyId: 'c',
      task: 'T',
      minutes: 30,
      aiPolicy: 'allowed_with_disclosure',
    });
    const open = q({ type: 'number' });
    const view = toldUsRows(
      {
        requestId: 'r',
        sentAt: new Date(0),
        answered: true,
        canReview: true,
        rows: [
          { question: text, answer: a(text.id, { text: 'Gulf' }), review: null },
          { question: file, answer: a(file.id, { fileId: 'f1' }), review: null },
          {
            question: work,
            answer: a(work.id, { text: 'Ten cases.', aiUse: 'Drafted with an assistant.' }),
            review: null,
          },
          { question: open, answer: null, review: null },
        ],
      },
      new Map([['c', 'LLM evaluation']]),
    );
    expect(view.rows.map((r) => [r.answer.kind, r.href, r.workText, r.aiUse, r.competency])).toEqual([
      ['text', null, null, null, null],
      ['file', '/api/files/f1/link', null, null, null],
      ['workSample', null, 'Ten cases.', 'Drafted with an assistant.', 'LLM evaluation'],
      ['none', null, null, null, null],
    ]);
  });
});
