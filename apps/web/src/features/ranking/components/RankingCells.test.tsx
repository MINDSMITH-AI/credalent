// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { CandidateRow } from '../domain/ranking.ts';
import { NameCell } from './RankingCells.tsx';

// AIV-P2-229: the request status chip on a Results row, an icon and a word, never colour alone (DESIGN.md).
// Synthetic cast only (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const sara: CandidateRow = { id: 'a-sara', personId: 'p-sara', name: 'Sara Al Qahtani', stage: 'new', score: null };
const show = (row: CandidateRow) =>
  render(
    <IntlProvider {...intl}>
      <NameCell row={row} jobId="j-sae" compact />
    </IntlProvider>,
  );

it('Scenario Outline: An answered request shows its chip on the candidate\'s row: "Answered" with its icon', () => {
  show({ ...sara, request: 'answered' });
  expect(screen.getByRole('link', { name: 'Sara Al Qahtani' })).toBeTruthy();
  // The icon is decorative: the word carries the meaning.
  expect(screen.getByText('Answered').querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
});

it('a row with no open request shows no chip', () => {
  show(sara);
  expect(screen.queryByText('Answered')).toBeNull();
});
