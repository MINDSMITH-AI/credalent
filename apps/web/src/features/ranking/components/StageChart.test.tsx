// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow } from '../domain/ranking.ts';
import { scoreY } from '../domain/stageChart.ts';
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
const show = (rows: CandidateRow[], anyAssessed = false) =>
  render(
    <IntlProvider {...intl}>
      <StageChart rows={rows} anyAssessed={anyAssessed} />
    </IntlProvider>,
  );

describe('Scenario: Accessible points', () => {
  it('names a dot with its figures and stage, as a keyboard stop, and repeats them in a table', () => {
    show([row(1, 'Sara Al Qahtani', 68, 84, 1), row(2, 'Casey Sample', 47, 73)]);
    const dot = screen.getByRole('img', { name: 'Sara Al Qahtani, 68, up to 84 if claims hold, Round 1 complete' });
    expect(dot.getAttribute('tabindex')).toBe('0');
    expect(within(dot).getByText('SQ')).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Casey Sample Evidence assessed 47 up to 73 if claims hold' })).toBeTruthy();
    expect(screen.getAllByText('Nobody yet')).toHaveLength(2);
  });
});

describe('Scenario: Sara on the chart', () => {
  it('hatches the claim from the backed score up to the bound, with a cobalt dot', () => {
    show([row(1, 'Sara Al Qahtani', 68, 84, 1)]);
    const claim = document.querySelector('rect[data-part="claimed"]');
    expect(Number(claim?.getAttribute('y'))).toBeCloseTo(scoreY(84));
    expect(Number(claim?.getAttribute('height'))).toBeCloseTo(scoreY(68) - scoreY(84));
    expect(claim?.getAttribute('fill')).toContain('url(#');
    expect(document.querySelector('circle')?.getAttribute('class')).toContain('fill-score-fill');
  });
});

describe('Scenario: No candidates', () => {
  it('says no one is assessed and draws no axes', () => {
    show([], false);
    expect(screen.getByText('No one assessed yet')).toBeTruthy();
    expect(document.querySelector('svg')).toBeNull();
  });
});

describe('Scenario: Claims', () => {
  it('draws a claims-only row to its band but states its exact "up to", and says so when no claim is open', () => {
    const claimsOnly = row(1, 'Blair Sample', 0, 67);
    if (claimsOnly.score)
      claimsOnly.score.band = { from: 60, to: 70, width: 10, measured: new Date('2026-12-04T00:00:00.000Z') };
    show([claimsOnly, row(2, 'Alex Sample', 55, 55)]);
    const banded = screen.getByRole('img', {
      name: 'Blair Sample, 0, up to 67 if claims hold, Evidence assessed',
    });
    // The hatched range ends in a cap at each end of the band.
    expect(banded.querySelectorAll('line')).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'Alex Sample, 55, no open claims, Evidence assessed' })).toBeTruthy();
  });

  it('says why when rows match but none has evidence, and keeps unread names apart', () => {
    show([{ ...row(1, 'Sara Al Qahtani', 0, 0), score: null, noEvidence: true }]);
    expect(screen.getByText('No evidence to score yet')).toBeTruthy();
    cleanup();
    const unread = (n: number) => ({ ...row(n, 'x', 40, 50), name: null, fileName: `cv-${n}.pdf` });
    show([unread(1), unread(2)]);
    expect(screen.getByRole('img', { name: /^Name not read yet, cv-1\.pdf, 40/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Name not read yet, cv-2\.pdf, 40/ })).toBeTruthy();
  });

  it('says the filters match nobody, not that no one is assessed', () => {
    show([], true);
    expect(screen.getByText('No one to chart with these filters.')).toBeTruthy();
  });
});

describe('Scenario: Neutral colours', () => {
  it('draws dots in the score colour, never a status colour', () => {
    show([row(1, 'Sara Al Qahtani', 68, 84, 1)]);
    expect(document.querySelector('circle')?.getAttribute('class')).toBe('fill-score-fill stroke-surface');
    expect(document.querySelector('svg')?.innerHTML).not.toMatch(/ok-|danger|warn|red|green/);
  });
});
