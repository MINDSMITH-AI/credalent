// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow } from '../domain/ranking.ts';
import { StageChart } from './StageChart.tsx';

// AIV-P1-035. Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (n: number, name: string, backed: number, upTo: number, round?: number): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name,
  stage: 'new',
  score: {
    rank: n,
    backedScore: backed,
    upperBound: upTo,
    verifiedScore: null,
    skills: [],
    meetsNeed: 3,
    competencyCount: 6,
    confidence: 'Low',
    missing: [],
    investigate: [],
    band: null,
    assessedAt: new Date('2026-12-04T12:00:00.000Z'),
  },
  ...(round && {
    interview: { id: 'i', round, roundName: null, status: 'completed' as const, scheduledAt: null, today: false },
  }),
});
const show = (rows: CandidateRow[]) =>
  render(
    <IntlProvider {...intl}>
      <StageChart rows={rows} />
    </IntlProvider>,
  );

describe('Scenario: Accessible points', () => {
  it('names a dot with its figures and stage, as a keyboard stop, and repeats them in a table', () => {
    show([row(1, 'Sara Haddad', 68, 84, 1), row(2, 'Arjun Menon', 55, 78)]);
    const dot = screen.getByRole('img', { name: 'Sara Haddad, 68, up to 84 if claims hold, Round 1 complete' });
    expect(dot.getAttribute('tabindex')).toBe('0');
    expect(within(dot).getByText('SH')).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Arjun Menon Evidence assessed 55 78' })).toBeTruthy();
    expect(screen.getAllByText('Nobody yet')).toHaveLength(2);
  });
});

describe('Scenario: No candidates', () => {
  it('says no one is assessed and draws no axes', () => {
    show([{ ...row(1, 'Sara Haddad', 0, 0), score: null }]);
    expect(screen.getByText('No one assessed yet')).toBeTruthy();
    expect(document.querySelector('svg')).toBeNull();
  });
});

describe('Scenario: Neutral colours', () => {
  it('draws dots in ink, never a status colour', () => {
    show([row(1, 'Sara Haddad', 68, 84, 1)]);
    expect(document.querySelector('circle')?.getAttribute('class')).toBe('fill-text');
    expect(document.querySelector('svg')?.innerHTML).not.toMatch(/ok-|danger|warn|red|green/);
  });
});
