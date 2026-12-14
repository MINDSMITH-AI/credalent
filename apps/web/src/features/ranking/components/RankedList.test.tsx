// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow } from '../domain/ranking.ts';
import { RankedList } from './RankedList.tsx';

// AIV-P1-530: ranked rows share fixed columns. Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const unscored: CandidateRow = {
  id: 'a1',
  personId: 'p1',
  name: 'Tarek Mansour',
  stage: 'new',
  score: null,
  noEvidence: true,
};

describe('Scenario: Missing data states', () => {
  it('a row with no rank or score shows a dash in each of those columns, never 0 or a bar', () => {
    render(
      <IntlProvider {...intl}>
        <RankedList jobId="j1" rows={[unscored]} openId={null} onOpenChange={() => {}} />
      </IntlProvider>,
    );
    const row = screen.getByRole('heading', { name: 'Tarek Mansour' }).closest('li') as HTMLElement;
    expect(within(row).getAllByText('—')).toHaveLength(2);
    expect(within(row).queryByRole('img')).toBeNull();
    expect(within(row).getByText('TM')).toBeTruthy();
    expect(within(row).getByText('Needs evidence')).toBeTruthy();
  });
});
