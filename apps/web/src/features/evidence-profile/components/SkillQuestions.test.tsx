// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { purposeOf } from '../domain/skillQuestions.ts';
import { SkillQuestions } from './SkillQuestions.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (questions: Parameters<typeof SkillQuestions>[0]['questions'], onRetry = vi.fn()) =>
  render(
    <IntlProvider {...intl}>
      <SkillQuestions questions={questions} onRetry={onRetry} />
    </IntlProvider>,
  );
const question = {
  id: 'platform:rag',
  name: 'Retrieval and reranking',
  mandatory: true,
  required: 4,
  citations: [{ key: 'i1:0', source: 'CV, page 2', limit: 'CV statement only', quote: 'built a reranker' }],
};

// AIV-P1-564 "Interview question with a purpose".
it('Scenario: a claimed-only skill has a question with its purpose, citing the gap and its evidence', () => {
  show([{ ...question, state: 'claimed' }]);
  screen.getByRole('heading', { name: 'Retrieval and reranking' });
  screen.getByText('Claimed only, nothing to inspect');
  screen.getByText('Purpose: Check whether the claimed work was the candidate’s own');
  screen.getByText(/Walk me through one piece of work where you used Retrieval and reranking/);
  screen.getByText('Gap: mandatory, required Advanced (4 of 5)');
  screen.getByText('built a reranker');
});

it.each([
  ['contradicted', 'conflict'],
  ['insufficient', 'anyWork'],
  ['not_mentioned', 'anyWork'],
  ['requested', 'sentWork'],
  ['supported', 'level'],
] as const)('asks a %s gap for its own reason', (state, purpose) => {
  expect(purposeOf(state)).toBe(purpose);
});

it('draws nothing with no gap, and a plain error with a retry when the read failed', () => {
  expect(show([]).container.textContent).toBe('');
  cleanup();
  const retry = vi.fn();
  show('failed', retry);
  screen.getByRole('button', { name: /try again/i }).click();
  expect(retry).toHaveBeenCalled();
});
