// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvRetryView, CvState } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { WaitingCv } from '../domain/jobEvidence.ts';
import { WaitingCvs } from './WaitingCvs.tsx';

// AIV-P1-705: the Evidence step's applicants whose CV is not read yet. Synthetic ids only.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const cvRetry = (id: string) => ({ kind: 'cv', sourceId: `s-${id}`, jobId: 'j1' }) as const;
const waiting = (id: string, state: CvState, mayRetry = false): WaitingCv => ({
  personId: id,
  name: `Applicant ${id}`,
  cv: { state, retry: mayRetry ? cvRetry(id) : null },
});
const show = (rows: WaitingCv[]) => {
  const retry: CvRetryView = { pending: false, problemFor: () => null, queuedFor: () => false, onRetry: vi.fn() };
  const { container } = render(
    <IntlProvider {...intl}>
      <WaitingCvs rows={rows} retry={retry} />
    </IntlProvider>,
  );
  return { container, retry };
};
const rowOf = (id: string) => within(screen.getByRole('row', { name: new RegExp(`Applicant ${id}`) }));

describe('WaitingCvs', () => {
  it('says where each CV stands with the basis and no number, and offers "Try again" where the server does', async () => {
    const { container, retry } = show([
      waiting('a', 'reading'),
      waiting('b', 'received'),
      waiting('c', 'stuck', true),
      waiting('d', 'failed', true),
    ]);
    expect(screen.getByRole('heading', { name: '4 people not assessed yet' })).toBeTruthy();
    for (const id of ['a', 'b']) {
      expect(rowOf(id).getByText('Reading CV…')).toBeTruthy();
      expect(rowOf(id).queryByRole('button')).toBeNull();
    }
    expect(rowOf('c').getByText('CV not read yet')).toBeTruthy();
    expect(rowOf('d').getByText('We could not read this CV. Try again.')).toBeTruthy();
    for (const id of ['a', 'b', 'c', 'd']) expect(rowOf(id).getByText('Score: not yet available')).toBeTruthy();
    expect(screen.getAllByRole('columnheader')).toHaveLength(2);
    expect(screen.getByRole('table').textContent).not.toMatch(/\d/);
    await userEvent.click(rowOf('c').getByRole('button', { name: 'Try again for Applicant c' }));
    expect(retry.onRetry).toHaveBeenCalledExactlyOnceWith(cvRetry('c'));
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('draws nothing when no CV is waiting', () => {
    expect(show([]).container.textContent).toBe('');
  });

  it('shows ten a page', async () => {
    show(Array.from({ length: 12 }, (_, i) => waiting(String.fromCodePoint(97 + i), 'reading')));
    expect(screen.getAllByRole('row')).toHaveLength(11);
    await userEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });
});
