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

const block = () => screen.getByRole('link', { name: 'Sara Al Qahtani' }).parentElement?.parentElement;

// AIV-P1-787, F101 and F105: the avatar beside a name and one line under it, a fixed height whatever the row carries.
it('a compact name is one height with tags, a second line or nothing', () => {
  const extras: Partial<CandidateRow>[] = [
    {},
    { archived: true, request: 'answered', apart: { email: 'sara@example.com' } },
  ];
  for (const extra of extras) {
    show({ ...sara, ...extra });
    expect(block()?.className.split(' ')).toEqual(expect.arrayContaining(['h-14', 'max-w-72']));
    cleanup();
  }
  show({ ...sara, apart: { email: 'sara@example.com' } });
  expect(screen.getByText('sara@example.com')).toBeTruthy();
});

it('a long name and the address that tells namesakes apart are cut with their whole text kept, the address first', () => {
  show({ ...sara, apart: { email: 'sara@example.com' }, request: 'answered' });
  const link = screen.getByRole('link', { name: 'Sara Al Qahtani' });
  expect(link.getAttribute('title')).toBe('Sara Al Qahtani');
  expect(link.firstElementChild?.className).toContain('truncate');
  const apart = screen.getByTitle('sara@example.com');
  expect(apart.className).toContain('truncate');
  expect(apart.previousElementSibling).toBeNull();
});
