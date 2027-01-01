// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvRetryView, CvView } from '../domain/cvStatus.ts';
import { CvStatusLine } from './CvStatusLine.tsx';

// AIV-P1-468: a CV read with nothing found, or one that could not be read, says so with an icon and words, and offers
// what a person can do. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const retry = (): CvRetryView => ({ pending: false, problemFor: () => null, queuedFor: () => false, onRetry: vi.fn() });
const show = (cv: CvView, r: CvRetryView) =>
  render(
    <IntlProvider {...intl}>
      <CvStatusLine cv={cv} name="Daniel Novak" retry={r} />
    </IntlProvider>,
  );
const reassess = { kind: 'reassess', candidateId: 'p1', jobId: 'j1' } as const;

describe('CvStatusLine (AIV-P1-468)', () => {
  it('Scenario: A CV that was read but gave nothing says so, with "Re-assess"', async () => {
    const r = retry();
    show({ state: 'nothingFound', retry: reassess }, r);
    expect(screen.getByText('We read this CV but found nothing that speaks to this job’s competencies.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Re-assess Daniel Novak' }));
    expect(r.onRetry).toHaveBeenCalledWith(reassess);
  });

  it('Scenario: A CV that could not be read says so, with "Re-assess" and "Ask for another CV"', () => {
    show({ state: 'unreadable', retry: reassess, anotherCv: '/app/jobs/j1/message?selected=a1' }, retry());
    expect(screen.getByText('This CV could not be read.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-assess Daniel Novak' }).querySelector('svg')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ask for another CV from Daniel Novak' });
    expect(link.getAttribute('href')).toBe('/app/jobs/j1/message?selected=a1');
    expect(link.textContent).toBe('Ask for another CV');
  });

  it('AIV-P1-782: lines read and not used are counted, and it never says nothing was found', () => {
    show({ state: 'nothingFound', retry: null, uncited: 2 }, retry());
    expect(
      screen.getByText('2 lines from this CV were read but could not be used. Read the CV for them.'),
    ).toBeTruthy();
    expect(screen.queryByText(/found nothing/)).toBeNull();
  });

  it('AIV-P1-800: never asks for a "Re-assess" it does not offer, as on a closed job', () => {
    show({ state: 'needs_name', named: true, retry: null }, retry());
    expect(screen.getByText('Not assessed yet. Only the CV has been read.')).toBeTruthy();
    expect(screen.queryByText(/Choose Re-assess/)).toBeNull();
  });

  it('AIV-P2-251: a CV with no name asks for the name, with "Re-assess", and never says it could not be read', async () => {
    const r = retry();
    show({ state: 'needs_name', retry: reassess }, r);
    expect(screen.getByText(/we found no name in this CV. Add the candidate’s name/)).toBeTruthy();
    expect(screen.queryByText(/could not be read/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Re-assess Daniel Novak' }));
    expect(r.onRetry).toHaveBeenCalledWith(reassess);
  });

  it('a failed read keeps "Try again"', () => {
    show({ state: 'failed', retry: { kind: 'cv', sourceId: 's1', jobId: 'j1' } }, retry());
    expect(screen.getByRole('button', { name: 'Try again for Daniel Novak' }).querySelector('svg')).toBeTruthy();
  });
});

const compact = (cv: CvView) =>
  render(
    <IntlProvider {...intl}>
      <CvStatusLine cv={cv} name="Daniel Novak" compact />
    </IntlProvider>,
  );

// AIV-P1-801, R3: in the ranking's score column the whole sentence, which cannot wrap, widened the table past its card.
describe('compact, in a table cell', () => {
  it.each([
    [undefined, 'CV read, nothing found', 'We read this CV but found nothing'],
    [2, 'CV lines not used: read the CV', '2 lines from this CV were read'],
  ])('uncited %s: short words, the whole sentence kept in the tooltip', (uncited, words, whole) => {
    compact({ state: 'nothingFound', retry: null, ...(uncited && { uncited }) });
    expect(screen.getByText(words).parentElement?.title).toContain(whole);
  });

  it('any other status wraps inside its cell', () => {
    compact({ state: 'budgetUsed', retry: null });
    expect(screen.getByText(/daily AI budget/).className).toContain('whitespace-normal');
    expect(screen.getByText(/daily AI budget/).parentElement?.className).toContain('max-w-52');
  });
});
