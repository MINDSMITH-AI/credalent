// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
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
const readBoth = ['eval-harness', 'rag-notebook'];
async function renderCard(checks: Checks, name: string | null, read: string[] = readBoth, onRequest = vi.fn()) {
  const view = render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <GitHubChecks checks={checks} read={read} name={name} onRequest={onRequest} />
    </IntlProvider>,
  );
  return { onRequest, container: view.container };
}

it('says the repositories were read and authorship is unproven, once, with one action', async () => {
  const { onRequest } = await renderCard(unprovenChecks, 'Fatima Al Hammadi');
  expect(screen.getByText(/2 repositories read: eval-harness, rag-notebook/)).toBeTruthy();
  expect(screen.getAllByText(/Who wrote the repositories the CV links is not confirmed/)).toHaveLength(1);
  expect(screen.getByText(/not credited yet, so the score counts only the work that was inspected/)).toBeTruthy();
  expect(screen.queryByText('GitHub account not confirmed')).toBeNull();
  expect(screen.getByText('Observed')).toBeTruthy();
  expect(screen.getByText('Credited commits: not yet available')).toBeTruthy();
  // The visible text is the accessible name (WCAG 2.5.3).
  await userEvent.click(screen.getByRole('button', { name: 'Ask Fatima to sign in with GitHub' }));
  expect(onRequest).toHaveBeenCalledOnce();
});
it('counts the repositories read, not the flagged ones', async () => {
  await renderCard(unprovenChecks.slice(0, 1), 'Fatima', ['eval-harness', 'rag-notebook', 'dotfiles']);
  expect(screen.getByText(/3 repositories read: eval-harness, rag-notebook, dotfiles/)).toBeTruthy();
});
it('falls back when no first name is known', async () => {
  await renderCard(unprovenChecks, null);
  expect(screen.getByRole('button', { name: 'Ask the candidate to sign in with GitHub' })).toBeTruthy();
});
it('shows the proven line and no ask or unproven line', async () => {
  await renderCard(
    [{ sourceId: 's1', repository: 'eval-harness', provenAt: new Date('2026-12-05T23:00:00Z') }],
    'Fatima',
    ['eval-harness'],
  );
  expect(screen.getByText(/1 repository read: eval-harness/)).toBeTruthy();
  expect(screen.getByText('Account confirmed by GitHub sign-in, 6 Dec')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(/is not confirmed until/)).toBeNull();
});
it('shows the differs line', async () => {
  await renderCard([{ sourceId: 's1', repository: 'rag-notebook', proofDiffers: true }], 'Fatima');
  expect(screen.getByText('Confirmed account differs from the profile on the CV')).toBeTruthy();
});
it('mixed: one repository proven, one unproven and differing, shows all three lines and the ask', async () => {
  await renderCard(
    [
      { sourceId: 's1', repository: 'eval-harness', provenAt: new Date('2026-12-05T23:00:00Z') },
      { sourceId: 's2', repository: 'rag-notebook', loginCapped: true, proofDiffers: true },
    ],
    'Fatima',
  );
  expect(screen.getByText('Account confirmed by GitHub sign-in, 6 Dec')).toBeTruthy();
  expect(screen.getByText('Confirmed account differs from the profile on the CV')).toBeTruthy();
  expect(screen.getAllByText(/is not confirmed until/)).toHaveLength(1);
  expect(screen.getAllByRole('button')).toHaveLength(1);
});
it('says nothing was read when no repository was read', async () => {
  await renderCard([{ sourceId: 's1', repository: 'rag-notebook', proofDiffers: true }], 'Fatima', []);
  expect(screen.queryByText(/read:/)).toBeNull();
});
it('is reachable and operable by keyboard, and passes axe', async () => {
  const { onRequest, container } = await renderCard(unprovenChecks, 'Fatima');
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ask Fatima to sign in with GitHub' }));
  await userEvent.keyboard('{Enter}');
  expect(onRequest).toHaveBeenCalledOnce();
  expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
});
it('only presents: the checks, with their loginCapped flags, are not changed by rendering', async () => {
  const checks: Checks = structuredClone(unprovenChecks);
  await renderCard(checks, 'Fatima');
  expect(checks).toEqual(unprovenChecks);
});
