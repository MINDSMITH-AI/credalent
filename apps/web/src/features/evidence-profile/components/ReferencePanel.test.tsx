// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ReferencePanel, GitHubChecks } from './ReferencePanel.tsx';

afterEach(cleanup);
it('shows the relationship and answers without notes, and labels back-channel calls', async () => {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <ReferencePanel
        view={{
          references: [
            {
              sourceId: 's1',
              candidateId: 'c1',
              jobId: 'j1',
              calledOn: '2026-12-04',
              calledRole: 'manager',
              relativeLevel: 'more_senior',
              origin: 'back_channel',
              overlapFrom: '2023-03',
              overlapTo: '2025-06',
              claims: [{ itemId: 'i1', answer: 'did_not_confirm', excerpt: 'Built a Gulf Arabic eval set' }],
            },
          ],
        }}
      />
    </IntlProvider>,
  );
  expect(
    screen.getByText(
      'Reference call, 4 Dec · Manager, more senior · Worked together Mar 2023 to Jun 2025 · Back-channel: not nominated by the candidate',
    ),
  ).toBeTruthy();
  expect(screen.getByText('Did not confirm: Built a Gulf Arabic eval set')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});
it('names proven and mismatched sources separately, with one action for the unproven account', async () => {
  const onRequest = vi.fn();
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <GitHubChecks
        checks={[
          { sourceId: 's1', repository: 'eval-harness', provenAt: new Date('2026-12-05T23:00:00Z') },
          { sourceId: 's2', repository: 'rag-notebook', loginCapped: true, proofDiffers: true },
        ]}
        onRequest={onRequest}
      />
    </IntlProvider>,
  );
  expect(screen.getByText('Account confirmed by GitHub sign-in, 6 Dec')).toBeTruthy();
  expect(screen.getByText('Confirmed account differs from the profile on the CV')).toBeTruthy();
  expect(screen.getByText('GitHub account not confirmed')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Request evidence of GitHub account ownership' }));
  expect(onRequest).toHaveBeenCalledOnce();
});
