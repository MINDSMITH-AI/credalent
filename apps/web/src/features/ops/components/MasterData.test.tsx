// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EvalRuns } from './MasterData.tsx';

// AIV-P2-135: the past eval runs. Synthetic people only. The hub and lists: app/(ops)/ops/master-data/MasterDataLists.test.tsx.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

describe('master data', () => {
  it('shows past eval runs read-only, a discarded draft by name', () => {
    show(
      <EvalRuns
        runs={[
          {
            id: 'a',
            version: null,
            status: 'failed',
            requestedBy: 'x',
            requesterName: 'Theo Platform',
            finishedAt: null,
            requestedAt: new Date('2026-12-07T08:00:00Z'),
            tokens: 1200,
          },
        ]}
      />,
    );
    const row = screen.getByRole('row', { name: /Theo Platform/ });
    expect(row.textContent).toContain('Discarded draft');
    expect(row.textContent).toContain('Eval failed');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
