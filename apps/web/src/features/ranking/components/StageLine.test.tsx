// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RowInterview } from '../domain/ranking.ts';
import { StageLine } from './StageLine.tsx';

// AIV-P1-321 "A person's stage agrees across pages": the ranking, Candidates and the profile all draw this one line from
// the application's current interview, so a person whose intake stage is still "new" never reads "New" beside a round.
// Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const line = (row: { stage: 'new'; interview?: RowInterview }) =>
  render(
    <IntlProvider {...intl}>
      <StageLine row={row} />
    </IntlProvider>,
  ).container.textContent;
const round = (n: number, status: RowInterview['status']): RowInterview => ({
  id: `i-${n}`,
  round: n,
  roundName: null,
  status,
  scheduledAt: null,
  today: false,
});

describe("Scenario Outline: A person's stage agrees across pages", () => {
  it.each([
    ['Sara Okafor, Round 1 complete', round(1, 'completed'), 'Round 1 complete'],
    ['Arjun Menon, Round 2', round(2, 'in_progress'), 'Round 2 in progress'],
  ])('%s: intake still says "new", the line names the round', (_person, interview, stage) => {
    expect(line({ stage: 'new', interview })).toBe(stage);
  });

  it('no interview: the intake stage', () => {
    expect(line({ stage: 'new' })).toBe('New');
  });
});
