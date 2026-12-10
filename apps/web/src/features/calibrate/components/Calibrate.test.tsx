// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CalibrateData, CardState, CardsView } from '../domain/calibrate.ts';
import { Calibrate } from './Calibrate.tsx';

// AIV-P2-071: the page's states with plain props. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const JOB = '0190d4a2-0000-7000-8000-000000007100';
const card = (candidateId: string, rank: number, name: string, backedScore: number) => ({
  candidateId,
  rank,
  name,
  backedScore,
  reason: { competency: 'Product judgement', level: 3, claim: false },
  view: null,
  text: '',
});
const ready = (more: Partial<Extract<CalibrateData, { status: 'ready' }>> = {}): CalibrateData => ({
  status: 'ready',
  jobId: JOB,
  calibrationId: 'cal',
  cards: [card('sara', 1, 'Sara Al Qahtani', 68), card('rana', 19, 'Rana Malik', 29)],
  mine: { name: 'Layla Haddad', agreed: 4, recorded: 6, drafted: 0, of: 6 },
  others: [{ name: 'Head of Engineering', agreed: 5, of: 6 }],
  movedTogether: [{ name: 'Rana Malik', view: 'higher', rank: 19 }],
  ...more,
});

const idle: CardState = { view: null, text: '', status: 'idle' };
const cards = (states: Record<string, Partial<CardState>> = {}, over: Partial<CardsView> = {}): CardsView => ({
  state: (id) => ({ ...idle, ...states[id] }),
  focus: null,
  onChoose: vi.fn(),
  onReason: vi.fn(),
  onLeave: vi.fn(),
  onRetry: vi.fn(),
  ...over,
});
const show = (data: CalibrateData, view = cards()) =>
  render(
    <IntlProvider {...intl}>
      <Calibrate data={data} cards={view} />
    </IntlProvider>,
  );

describe('Calibrate', () => {
  it('Scenario: the page: title, optional intro, cards in rank order, "Skip to Interviews" beside the title', () => {
    show(ready());
    expect(screen.getByRole('heading', { name: 'Calibrate the ranking' })).toBeTruthy();
    expect(screen.getByText(/^Optional\. Check six candidates/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to Interviews' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/interviews`,
    );
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('#1');
    expect(items[0]?.textContent).toContain('Sara Al Qahtani · 68 of 100 backed by evidence');
    expect(items[1]?.textContent).toContain('#19');
    expect(items[1]?.textContent).toContain('Largest part of the score: Product judgement, backed at 3 of 5.');
    // Not shown in this ticket: the AI button and the rubric suggestion.
    expect(screen.queryByText(/Calibrate with AI|Suggested rubric change/)).toBeNull();
  });

  it('Scenario: every view control is icon-only: an accessible name from the word, in a radio group', () => {
    show(ready());
    const group = screen.getByRole('radiogroup', { name: 'Your view of Rana Malik' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['Agree', 'Should be higher', 'Should be lower']);
    // The word is not drawn beside the icon; each icon is decorative.
    expect(group.textContent).toBe('Your view of Rana Malik');
    expect(group.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3);
    expect(screen.getAllByRole('link', { name: /Interviews/ }).map((l) => l.textContent)).toEqual(['', '']);
  });

  it('Scenario: Say why I disagree: the chosen view in words and the required reason field linked to its error', async () => {
    const view = cards({ rana: { view: 'higher', status: 'needsReason' } });
    show(ready(), view);
    expect(screen.getByText('Your view: Should be higher')).toBeTruthy();
    const field = screen.getByLabelText('Why should Rana Malik rank higher? (required)');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(error?.textContent).toBe('Why should Rana Malik rank higher? (required)');
    await userEvent.click(screen.getAllByRole('radio', { name: 'Should be lower' })[1] as HTMLElement);
    expect(view.onChoose).toHaveBeenCalledWith('rana', 'lower', true);
    await userEvent.type(field, 'x');
    expect(view.onReason).toHaveBeenCalledWith('rana', 'x');
    await userEvent.tab();
    expect(view.onLeave).toHaveBeenCalledWith('rana');
  });

  it('lower reads "rank lower"; Agree has no reason field', () => {
    show(ready(), cards({ sara: { view: 'agree' }, rana: { view: 'lower' } }));
    expect(screen.getAllByLabelText(/^Why should/)).toHaveLength(1);
    expect(screen.getByLabelText('Why should Rana Malik rank lower? (required)')).toBeTruthy();
  });

  it('Scenario: Save fails: says so, the choice and the reason stay, and Try again retries', async () => {
    const view = cards({ rana: { view: 'higher', text: 'Led the pricing launch.', status: 'failed' } });
    show(ready(), view);
    expect(screen.getByRole('alert').textContent).toBe('Your view was not saved. Try again.');
    expect((screen.getByLabelText(/^Why should Rana/) as HTMLInputElement).value).toBe('Led the pricing launch.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(view.onRetry).toHaveBeenCalledWith('rana');
  });

  it('Scenario: agreement from both people, and who moved together', () => {
    show(ready({ mine: { name: 'Layla Haddad', agreed: 4, recorded: 6, drafted: 6, of: 6 } }));
    const summary = screen.getByRole('region', { name: 'Agreement so far' });
    expect(summary.textContent).toContain('4 of 6');
    expect(summary.textContent).toContain('agreed by Layla Haddad · 6 drafted by AI');
    expect(summary.textContent).toContain('Head of Engineering: 5 of 6');
    expect(summary.textContent).toContain('Both of you rated Rana Malik higher than #19.');
  });

  it('Scenario: fewer than six assessed: the cards that exist and the note', () => {
    show(ready());
    expect(screen.getByText('Calibration works best with at least six assessed candidates.')).toBeTruthy();
    expect(screen.queryByText(/Four from the top/)).toBeNull();
  });

  it('with no approved scoring guide, or nobody scored, says why there is nothing to check', () => {
    show({ status: 'awaitingRubric', jobId: JOB });
    expect(screen.getByText(/^Calibration starts once the scoring guide is approved/)).toBeTruthy();
    cleanup();
    show({ status: 'nobody', jobId: JOB });
    expect(screen.getByText(/^Nobody is assessed yet/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to Interviews' })).toBeTruthy();
  });
});
