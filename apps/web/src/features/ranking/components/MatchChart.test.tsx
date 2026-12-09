// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow } from '../domain/ranking.ts';
import { MatchChart } from './MatchChart.tsx';

// AIV-P1-385: a ranking chart a recruiter can read. Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (n: number, name: string, backed: number, verified: number | null, upTo = backed): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name,
  stage: 'new',
  score: {
    rank: n,
    backedScore: backed,
    upperBound: upTo,
    verifiedScore: verified,
    skills: [],
    meetsNeed: 3,
    competencyCount: 6,
    confidence: 'Low',
    missing: [],
    investigate: [],
    band: null,
    assessedAt: new Date('2026-12-04T12:00:00.000Z'),
  },
});

const show = (rows: CandidateRow[]) =>
  render(
    <IntlProvider {...intl}>
      <MatchChart rows={rows} />
    </IntlProvider>,
  );

describe('Scenario: Chart names', () => {
  it('labels each dot with a first name, makes it a keyboard stop and lists name, score and up-to in a table', () => {
    show([row(1, 'Sara Haddad', 80, 60, 90), row(2, 'Arjun Menon', 64, 30, 70)]);
    const dot = screen.getByRole('img', { name: 'Sara Haddad: 80 of 100 backed by evidence, 75% verified' });
    expect(dot.getAttribute('tabindex')).toBe('0');
    expect(within(dot).getByText('Sara')).toBeTruthy();
    expect(screen.queryByText('SH')).toBeNull();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('row', { name: 'Sara Haddad 80 of 100 75% 90 of 100' })).toBeTruthy();
  });

  it('draws the claim range hatched, never solid', () => {
    show([row(1, 'Sara Haddad', 80, 60, 90)]);
    const hatch = document.querySelector('rect[fill="url(#claim-hatch)"]');
    expect(hatch).not.toBeNull();
    expect(document.querySelector('pattern#claim-hatch')).not.toBeNull();
  });
});

describe('Scenario: Top 3 rule matches the data', () => {
  // SAFETY: mutation check: the unplotted top-3 line dropped -> this test failed (Huda not named).
  it('names a top-3 candidate who is not plotted for want of a verified share', () => {
    show([row(1, 'Sara Haddad', 80, 60), row(2, 'Arjun Menon', 64, 30), row(3, 'Huda Rahman', 61, null)]);
    expect(screen.getByText(/Filled dots are your top 3 with a score\./)).toBeTruthy();
    expect(screen.getByText('Huda Rahman is in your top 3 but not plotted: no verified share yet.')).toBeTruthy();
  });
});

describe('Scenario: Empty zone explained', () => {
  it('says why when nobody is in "Interview now"', () => {
    show([row(1, 'Arjun Menon', 64, 30)]);
    expect(screen.getByText('No one yet meets the bar on every must-have')).toBeTruthy();
  });

  it('says nothing about an empty zone when someone is in it', () => {
    show([row(1, 'Sara Haddad', 80, 60)]);
    expect(screen.queryByText('No one yet meets the bar on every must-have')).toBeNull();
  });
});
