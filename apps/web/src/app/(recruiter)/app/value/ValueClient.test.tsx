// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ThinRow } from '@/features/insights/domain/value.ts';

const onOpen = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/features/evidence-requests/hooks/useEvidenceRequestController.ts', () => ({
  useEvidenceRequestController: () => ({ status: 'idle', onOpen }),
}));
const { ThinDraft } = await import('./ValueClient.tsx');

afterEach(() => {
  cleanup();
  onOpen.mockClear();
});
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row: ThinRow = {
  jobId: 'job-1',
  jobTitle: 'Senior AI Engineer',
  competencyId: 'comp-1',
  name: 'Cost and reliability',
  weightPercent: 15,
  backed: 3,
  of: 10,
  unbacked: ['p1'],
  candidates: [{ candidateId: 'p1', name: 'Daniel Novak' }],
};

describe('Feature: a per-competency request asks about that competency only (AIV-P1-455, #1441)', () => {
  // SAFETY: mutation check: removed `competencyId: row.competencyId` from the button's onOpen -> this test failed
  it('Scenario: the button opens the draft with the competency id on every candidate', async () => {
    render(
      <IntlProvider {...intl}>
        <ThinDraft row={row} canSend policy={{} as never} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Cost and reliability/ }));
    expect(onOpen).toHaveBeenCalledWith([{ candidateId: 'p1', name: 'Daniel Novak', competencyId: 'comp-1' }]);
  });
});
