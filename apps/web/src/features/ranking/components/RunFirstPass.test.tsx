/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FirstPassRowView } from '../domain/firstPass.ts';
import type { CandidateRow } from '../domain/ranking.ts';
import { RunFirstPass } from './RunFirstPass.tsx';

// AIV-P1-496: the row's "Run first pass" and its shared preview. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = {
  id: 'a1',
  personId: 'p1',
  name: 'Omar Haddad',
  stage: 'new',
  score: null,
  firstPass: { candidateId: 'p1', jobId: 'j1' },
} as CandidateRow;
const view = (more: Partial<FirstPassRowView> = {}): FirstPassRowView => ({
  openFor: null,
  queued: new Set(),
  refused: new Set(),
  onOpen: vi.fn(),
  onConfirm: vi.fn(async () => {}),
  onCancel: vi.fn(),
  ...more,
});
const show = (v: FirstPassRowView) =>
  render(
    <IntlProvider {...intl}>
      <RunFirstPass row={row} view={v} />
    </IntlProvider>,
  );

describe('RunFirstPass', () => {
  it('the button only opens the preview: nothing is confirmed', async () => {
    const v = view();
    show(v);
    await userEvent.click(screen.getByRole('button', { name: 'Run first pass for Omar Haddad' }));
    expect(v.onOpen).toHaveBeenCalledWith({ candidateId: 'p1', jobId: 'j1', name: 'Omar Haddad' });
    expect(v.onConfirm).not.toHaveBeenCalled();
  });

  it('the open preview says nothing changes until Confirm, and Confirm runs it', async () => {
    const v = view({ openFor: 'p1' });
    show(v);
    expect(screen.getByText(/Nothing changes until you confirm\./)).toBeTruthy();
    expect(v.onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Run first pass' }));
    expect(v.onConfirm).toHaveBeenCalledOnce();
  });

  it('a person who left the job says nothing ran, and keeps the button to open it again', () => {
    show(view({ refused: new Set(['p1']) }));
    expect(screen.getByText(/nothing ran/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Run first pass for / })).toBeTruthy();
    expect(screen.getByRole('status')).toBe(document.activeElement);
  });

  it('after it is queued the row says so, moves focus to it and offers no second run', () => {
    show(view({ queued: new Set(['p1']) }));
    expect(screen.getByRole('status')).toBe(document.activeElement);
    expect(screen.getByText('First pass started. The row updates when it is done.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
