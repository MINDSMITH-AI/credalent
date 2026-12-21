// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { CandidateRow } from '../domain/ranking.ts';
import { RowMenu } from './RowMenu.tsx';

// AIV-P1-703: "Re-read CV and links" opens a preview; the request goes out only on Confirm. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const reread = { kind: 'reread', candidateId: 'p1', jobId: 'j1' } as const;
const row = { id: 'a1', personId: 'p1', name: 'Fatima Al Hammadi', reread } as unknown as CandidateRow;
const view = (): CvRetryView => ({ pending: false, problemFor: () => null, queuedFor: () => false, onRetry: vi.fn() });
const show = (retry: CvRetryView) =>
  render(
    <IntlProvider {...intl}>
      <RowMenu row={row} jobId="j1" retry={retry} />
    </IntlProvider>,
  );

describe('RowMenu: Re-read CV and links (AIV-P1-703)', () => {
  it('Scenario: the preview changes nothing until Confirm, and Escape closes it without asking', async () => {
    const retry = view();
    show(retry);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more actions for fatima/i }));
    await user.click(await screen.findByRole('menuitem', { name: /re-read fatima al hammadi/i }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(retry.onRetry).not.toHaveBeenCalled();
    expect(
      (await axe.run(screen.getByRole('dialog'), { rules: { 'color-contrast': { enabled: false } } })).violations,
    ).toEqual([]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(retry.onRetry).not.toHaveBeenCalled();
  });

  it('Scenario: Confirm asks once, for that candidate and job', async () => {
    const retry = view();
    show(retry);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more actions for fatima/i }));
    await user.click(await screen.findByRole('menuitem', { name: /re-read fatima al hammadi/i }));
    await user.click(await screen.findByRole('button', { name: 'Re-read' }));
    expect(retry.onRetry).toHaveBeenCalledTimes(1);
    expect(retry.onRetry).toHaveBeenCalledWith(reread);
  });
});
