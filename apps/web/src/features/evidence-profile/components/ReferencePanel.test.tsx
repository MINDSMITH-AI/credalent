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
type Checks = Parameters<typeof GitHubChecks>[0]['checks'];
const unprovenChecks: Checks = [
  { sourceId: 's1', repository: 'eval-harness', loginCapped: true },
  { sourceId: 's2', repository: 'rag-notebook', loginCapped: true },
];
async function renderCard(checks: Checks, name: string | null, onRequest = vi.fn()) {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <GitHubChecks checks={checks} name={name} onRequest={onRequest} />
    </IntlProvider>,
  );
  return onRequest;
}

it('says the repositories were read and authorship is unproven, once, with one action', async () => {
  const onRequest = await renderCard(unprovenChecks, 'Fatima Al Hammadi');
  expect(screen.getByText(/2 repositories read: eval-harness, rag-notebook/)).toBeTruthy();
  expect(screen.getAllByText(/Authorship is unproven until they sign in with GitHub/)).toHaveLength(1);
  expect(screen.getByText(/not credited yet, so the score counts only what is inspected/)).toBeTruthy();
  expect(screen.queryByText('GitHub account not confirmed')).toBeNull();
  expect(screen.getByText('Observed')).toBeTruthy();
  expect(screen.getByText('Not yet available')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Request evidence of GitHub account ownership' }));
  expect(onRequest).toHaveBeenCalledOnce();
  expect(screen.getByText('Ask Fatima to sign in with GitHub')).toBeTruthy();
});
it('falls back when no first name is known', async () => {
  await renderCard(unprovenChecks, null);
  expect(screen.getByText('Ask the candidate to sign in with GitHub')).toBeTruthy();
});
it('shows the proven line and no ask or unproven line', async () => {
  await renderCard(
    [{ sourceId: 's1', repository: 'eval-harness', provenAt: new Date('2026-12-05T23:00:00Z') }],
    'Fatima',
  );
  expect(screen.getByText('Account confirmed by GitHub sign-in, 6 Dec')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(/Authorship is unproven/)).toBeNull();
});
it('shows the differs line', async () => {
  await renderCard([{ sourceId: 's1', repository: 'rag-notebook', proofDiffers: true }], 'Fatima');
  expect(screen.getByText('Confirmed account differs from the profile on the CV')).toBeTruthy();
});
it('does not claim a read when none was, and states the basis as not yet available', async () => {
  await renderCard([], 'Fatima');
  expect(screen.getByText('No repository linked from the CV has been read')).toBeTruthy();
  expect(screen.queryByText(/repositor(y|ies) read:/)).toBeNull();
  expect(screen.getByText('Not yet available')).toBeTruthy();
});
it('only presents: the checks, with their loginCapped flags, are not changed by rendering', async () => {
  const checks: Checks = structuredClone(unprovenChecks);
  await renderCard(checks, 'Fatima');
  expect(checks).toEqual(unprovenChecks);
});
