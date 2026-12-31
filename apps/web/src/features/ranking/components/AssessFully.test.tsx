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

  it('AIV-P1-782: once done, the message links to them where the page lists them', () => {
    render(
      <IntlProvider {...intl}>
        <AssessPreview view={view({ done: 7 })} themHref="#not-assessed" />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe('7 people moved to full assessment. See them');
    expect(screen.getByRole('link', { name: 'See them' }).getAttribute('href')).toBe('#not-assessed');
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

// AIV-P2-163: a request for someone held may still be only questions and practical facts.
const render2 = (v: AssessFullyView, askOwn?: () => void) =>
  render(
    <IntlProvider {...intl}>
      <AssessPreview view={v} {...(askOwn && { askOwn })} />
    </IntlProvider>,
  );

describe('Assess fully before a request: "Ask your own questions instead"', () => {
  it('opened for a request, it offers a request of only questions and facts, and assesses nothing for it', async () => {
    const v = view({ preview: { targets: [fatima], why: 'request' } });
    const askOwn = vi.fn();
    render2(v, askOwn);
    expect(screen.getByText(/nothing in them is scored/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ask your own questions instead' }));
    expect(askOwn).toHaveBeenCalledOnce();
    expect(v.onConfirm).not.toHaveBeenCalled();
  });

  it('opened for an interview, it does not', () => {
    render2(view({ preview: { targets: [fatima], why: 'interview' } }), vi.fn());
    expect(screen.queryByRole('button', { name: 'Ask your own questions instead' })).toBeNull();
  });
});
