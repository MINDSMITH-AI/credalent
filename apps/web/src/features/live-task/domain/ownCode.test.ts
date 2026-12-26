import type { SuggestedQuestions } from '@credalent/assessment';
import { describe, expect, it } from 'vitest';
import { codeQuestion } from './ownCode.ts';

const file = {
  competencyId: 'retrieval',
  sourceId: 'eval-harness',
  commitSha: 'a1b2c3d',
  path: 'eval/grader.py',
  startLine: 40,
  endLine: 92,
};
const asked = (code: object, competencyId = 'retrieval') =>
  ({
    status: 'suggested',
    gaps: [
      {
        competencyId,
        questions: [
          { text: 'Which eval sets do you keep?', citations: [] },
          { text: 'Why does the grader round here?', citations: [], code: [{ ...file, ...code }] },
        ],
      },
    ],
  }) as unknown as SuggestedQuestions;

describe('The question suggested for the candidate’s own lines (AIV-P2-103)', () => {
  it('is the one that cites those lines, in the same file at the same commit', () => {
    expect(codeQuestion(file, asked({ startLine: 60, endLine: 61 }))).toBe('Why does the grader round here?');
  });

  it.each([
    ['other lines', { startLine: 93, endLine: 99 }],
    ['lines partly outside those shown', { startLine: 92, endLine: 99 }],
    ['another commit', { commitSha: 'ffffff0' }],
    ['another file', { path: 'eval/run.py' }],
    ['another repository', { sourceId: 'other' }],
  ])('is not one about %s', (_, code) => {
    expect(codeQuestion(file, asked(code))).toBeUndefined();
  });

  it('is not one that also cites lines the candidate would not see', () => {
    const set = asked({});
    if (set.status === 'suggested') set.gaps[0]?.questions[1]?.code?.push({ ...file, path: 'eval/run.py' });
    expect(codeQuestion(file, set)).toBeUndefined();
  });

  it('is none for another competency, or before questions were suggested', () => {
    expect(codeQuestion(file, asked({}, 'cost'))).toBeUndefined();
    expect(codeQuestion(file, { status: 'not_suggested', resultId: 'r1' })).toBeUndefined();
    expect(codeQuestion(file, null)).toBeUndefined();
  });
});
