/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AssessFullyView } from '../domain/assessFully.ts';
import type { CandidateRow } from '../domain/ranking.ts';
import { AssessPreview, AssessRow } from './AssessFully.tsx';

// AIV-P2-161: the row's "Assess fully" and its shared preview. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const fatima = { candidateId: 'p1', jobId: 'j1', name: 'Fatima Al Hammadi' };
const mark = { candidateId: 'p2', jobId: 'j1', name: 'Mark Reyes' };
const row = {
  id: 'a1',
  personId: 'p1',
  name: fatima.name,
  stage: 'new',
  score: null,
  held: true,
  assess: { candidateId: 'p1', jobId: 'j1' },
} as CandidateRow;
const view = (more: Partial<AssessFullyView> = {}): AssessFullyView => ({
  preview: null,
  queued: new Set(),
  done: null,
  refused: false,
  onOpen: vi.fn(),
  onConfirm: vi.fn(async () => {}),
  onCancel: vi.fn(),
  ...more,
});
const show = (v: AssessFullyView) =>
  render(
    <IntlProvider {...intl}>
      <AssessPreview view={v} />
      <AssessRow row={row} view={v} />
    </IntlProvider>,
  );

describe('Assess fully', () => {
  it('the row button only opens the preview: nothing is confirmed', async () => {
    const v = view();
    show(v);
    await userEvent.click(screen.getByRole('button', { name: 'Assess fully: Fatima Al Hammadi' }));
    expect(v.onOpen).toHaveBeenCalledWith([fatima]);
    expect(v.onConfirm).not.toHaveBeenCalled();
  });

  it('the preview says what starts, who for, and that nothing is sent; Confirm runs it, Cancel does not', async () => {
    const v = view({ preview: { targets: [fatima, mark] } });
    show(v);
    expect(
      screen.getByText(
        'Assess 2 people fully for this job. Their repositories and links are read and their evidence is scored. Nothing is sent to them.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Mark Reyes')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(v.onCancel).toHaveBeenCalledOnce();
    expect(v.onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Assess fully' }));
    expect(v.onConfirm).toHaveBeenCalledOnce();
  });

  it('opened from an evidence request, it says she must be assessed first', () => {
    show(view({ preview: { targets: [fatima], why: 'request' } }));
    expect(screen.getByText(/Fatima Al Hammadi must be assessed first: the request asks/)).toBeTruthy();
  });

  it('after it is confirmed the row says so, moves focus to it and offers no second run', () => {
    show(view({ queued: new Set(['p1']) }));
    expect(screen.getByText('Assessment started. The row updates when it is done.')).toBe(document.activeElement);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
