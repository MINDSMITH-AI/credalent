// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CalibrateData, CardState, CardsView } from '../domain/calibrate.ts';
import type { DraftCard, DraftView } from '../domain/draft.ts';
import { Calibrate } from './Calibrate.tsx';

// AIV-P2-071 and AIV-P2-142: the page's states with plain props. Synthetic cast only.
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
  others: [null],
});
const ready = (more: Partial<Extract<CalibrateData, { status: 'ready' }>> = {}): CalibrateData => ({
  status: 'ready',
  jobId: JOB,
  calibrationId: 'cal',
  cards: [card('sara', 1, 'Sara Al Qahtani', 68), card('rana', 19, 'Rana Malik', 29)],
  mine: { name: 'Layla Haddad', agreed: 4, recorded: 6, drafted: 0, of: 6 },
  others: [{ userId: 'user-head', name: 'Head of Engineering', agreed: 5, of: 6 }],
  movedTogether: [{ name: 'Rana Malik', view: 'higher', rank: 19 }],
  reasons: 2,
  canPropose: true,
  rubric: { version: 2, approvedAt: new Date('2026-12-08T08:00:00.000Z') },
  notAssessed: 0,
  notScored: 0,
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
  onConfirmed: vi.fn(),
  ...over,
});
const drafts = (over: Partial<DraftView> = {}): DraftView => ({
  status: 'idle',
  cards: [],
  confirmable: true,
  onDraft: vi.fn(),
  onDiscard: vi.fn(),
  onConfirm: vi.fn(async () => undefined),
  onEdit: vi.fn(),
  onLeaveOut: vi.fn(),
  onChoose: vi.fn(),
  onReason: vi.fn(),
  ...over,
});
const show = (data: CalibrateData, view = cards(), draft = drafts(), canDraft = false) =>
  render(
    <IntlProvider {...intl}>
      <Calibrate
        data={data}
        cards={view}
        draft={draft}
        canDraft={canDraft}
        suggestion={{ view: { status: 'none' }, pending: false, error: null, onPropose: vi.fn(), onKeep: vi.fn() }}
      />
    </IntlProvider>,
  );
const cite = { itemId: 'item-rana', label: 'CV', quote: 'Led the decision to drop the manual review queue' };
const drafted = (candidateId: string, view: 'agree' | 'higher', reason: string | null): DraftCard => ({
  candidateId,
  draft: { view, reason, citations: [cite], seal: 'seal' },
  view,
  text: reason ?? '',
  editing: false,
});

describe('Calibrate', () => {
  it('Scenario: the page: title, optional intro, cards in rank order, "Skip to Interviews" beside the title', () => {
    show(ready());
    expect(screen.getByRole('heading', { name: 'Calibrate' })).toBeTruthy();
    expect(
      screen.getByText(/^Check that everyone reads the scoring guide the same way\. Optional\./).textContent,
    ).not.toContain('let Credalent draft');
    expect(screen.getByRole('link', { name: 'Open the scoring guide' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/rubric`,
    );
    expect(screen.getByRole('link', { name: 'Skip to Interviews' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/interviews`,
    );
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('#1');
    expect(items[0]?.textContent).toContain('Sara Al Qahtani · 68 of 100 backed by evidence');
    expect(items[1]?.textContent).toContain('#19');
    expect(items[1]?.textContent).toContain(
      'Largest part of the score: Product judgement, backed at Proficient (3 of 5).',
    );
    // Not shown where it cannot run (no dead control). The suggestion's own states are SuggestedChange.test.tsx's.
    expect(screen.queryByText(/Calibrate with AI/)).toBeNull();
    expect(screen.getByRole('region', { name: 'Suggested scoring guide change' })).toBeTruthy();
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
    // SAFETY: mutation check: `stored` dropped from the card's "Your view" condition -> this test failed (shown before its reason)
    expect(screen.queryByText('Your view: Should be higher')).toBeNull();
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

  it('"Your view" appears once the reason is saved (AIV-P1-488)', () => {
    show(ready(), cards({ rana: { view: 'higher', text: 'Shipped the launch', status: 'saved' } }));
    expect(screen.getByText('Your view: Should be higher')).toBeTruthy();
  });

  it('the heading counts the cards it lists and says who is not shown (AIV-P1-488)', () => {
    show(ready({ notAssessed: 1, notScored: 2 }));
    // SAFETY: mutation check: heading read a fixed "Six" -> this test failed ("2 candidates to check" absent)
    expect(screen.getByRole('heading', { name: '2 candidates to check' })).toBeTruthy();
    expect(screen.getByText('1 not assessed yet is not shown')).toBeTruthy();
    expect(screen.getByText('2 with no evidence to score yet are not shown')).toBeTruthy();
    cleanup();
    show(ready());
    expect(screen.queryByText(/not shown/)).toBeNull();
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

  it('Scenario: "Calibrate with AI" keeps its words beside the sparkle, and the intro offers it', async () => {
    const draft = drafts();
    show(ready(), cards(), draft, true);
    expect(screen.getByText(/Check six candidates/)).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Calibrate with AI' });
    expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    await userEvent.click(button);
    expect(draft.onDraft).toHaveBeenCalled();
  });

  it('Scenario: The whole task fails: the page says so and the six cards stay ready', () => {
    show(ready(), cards(), drafts({ status: 'failed' }), true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Credalent could not draft views this time. You can still record them yourself.',
    );
    expect(screen.getByRole('radiogroup', { name: 'Your view of Rana Malik' })).toBeTruthy();
  });

  it('Scenario: Draft and confirm all: the preview, each view in words with its sources, a blank card, Confirm all', async () => {
    const draft = drafts({
      status: 'open',
      cards: [
        drafted('sara', 'agree', null),
        { ...drafted('rana', 'higher', 'A claim a request could back.'), draft: null, view: null, text: '' },
      ],
    });
    show(ready(), cards(), draft, true);
    const preview = screen.getByRole('region', { name: 'Views drafted by AI' });
    expect(within(preview).getByText('Drafted by AI: Agree')).toBeTruthy();
    expect(within(preview).getByText('No draft for this candidate')).toBeTruthy();
    expect(within(preview).getByText('Cited sources')).toBeTruthy();
    // The cited words are marked as evidence (the highlighter), with their source's label.
    expect(preview.querySelector('mark')?.textContent).toContain(cite.quote);
    // The AI button is gone while the preview is open: one primary button, "Confirm all".
    expect(screen.queryByRole('button', { name: 'Calibrate with AI' })).toBeNull();
    await userEvent.click(within(preview).getByRole('button', { name: 'Discard' }));
    expect(draft.onDiscard).toHaveBeenCalled();
    await userEvent.click(within(preview).getByRole('button', { name: 'Confirm all' }));
    expect(draft.onConfirm).toHaveBeenCalled();
  });

  it('Scenario: Icon controls say what they do: edit and leave out are icon-only with their words as names', async () => {
    const draft = drafts({ status: 'open', cards: [drafted('rana', 'higher', 'A claim a request could back.')] });
    show(ready(), cards(), draft, true);
    expect(screen.getByText('Drafted by AI: Should be higher')).toBeTruthy();
    expect(screen.getByText('A claim a request could back.')).toBeTruthy();
    const edit = screen.getByRole('button', { name: 'Edit your view of Rana Malik' });
    const leaveOut = screen.getByRole('button', { name: 'Leave out the draft for Rana Malik' });
    expect([edit.textContent, leaveOut.textContent]).toEqual(['', '']);
    await userEvent.click(edit);
    expect(draft.onEdit).toHaveBeenCalledWith('rana');
    await userEvent.click(leaveOut);
    expect(draft.onLeaveOut).toHaveBeenCalledWith('rana');
  });

  it('Scenario: Editing one draft: its view radios and reason field, and it then reads as your view', async () => {
    const editing = { ...drafted('rana', 'agree', null), view: 'higher' as const, text: '', editing: true };
    const draft = drafts({ status: 'open', cards: [editing], confirmable: false });
    show(ready(), cards(), draft, true);
    const preview = screen.getByRole('region', { name: 'Views drafted by AI' });
    expect(within(preview).getByText('Your view: Should be higher')).toBeTruthy();
    expect(within(preview).getByRole('button', { name: 'Confirm all' }).hasAttribute('disabled')).toBe(true);
    await userEvent.type(within(preview).getByLabelText('Why should Rana Malik rank higher? (required)'), 'L');
    expect(draft.onReason).toHaveBeenCalledWith('rana', 'L');
    await userEvent.click(within(preview).getByRole('radio', { name: 'Should be lower' }));
    expect(draft.onChoose).toHaveBeenCalledWith('rana', 'lower');
  });
});

describe('Scenario: Calibrate shows agreement with its basis (AIV-P1-513)', () => {
  it('shows "Scorers agree" observed on the double-scored, the biggest gap, the version, and Agree or Discuss in words', () => {
    const both = ready({
      cards: [
        { ...card('sara', 1, 'Sara Al Qahtani', 68), view: 'agree', others: ['agree'] },
        { ...card('rana', 19, 'Rana Malik', 29), view: 'higher', others: ['lower'] },
      ],
    });
    show(both);
    expect(screen.getByText('Scorers agree').parentElement?.textContent).toBe(
      'Scorers agree50%ObservedOn 2 double-scored candidates',
    );
    expect(screen.getByText('Biggest gap').parentElement?.textContent).toBe(
      'Biggest gapRana MalikObservedShould be higher · Should be lower',
    );
    expect(screen.getByText('Scoring guide version').parentElement?.textContent).toBe(
      'Scoring guide version2ObservedApproved 8 Dec',
    );
    const table = screen.getByRole('table', { name: 'Where scorers differ' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Candidate', 'You', 'Head of Engineering', 'Credalent', 'Agreement']);
    expect(within(table).getByRole('row', { name: /^Sara Al Qahtani/ }).textContent).toContain('Agree');
    expect(within(table).getByRole('row', { name: /^Rana Malik/ }).textContent).toContain('Discuss');
  });

  it('with nobody double-scored: "Not yet available" and an Empty state saying what will appear', () => {
    show(ready());
    expect(screen.getByText('Scorers agree').parentElement?.textContent).toBe(
      'Scorers agreeNot yet availableShows once two people give a view of the same candidate',
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Nobody has double-scored yet' })).toBeTruthy();
  });

  it('says the version changed when the six were ranked on one that is no longer approved', () => {
    show(ready({ rubric: null }));
    expect(screen.getByText('Scoring guide version').parentElement?.textContent).toBe(
      'Scoring guide versionChangedObservedThe six were ranked on an earlier version',
    );
  });

  it('draws no assistant strip without a way to ask', () => {
    show(ready());
    expect(screen.queryByText('Ask Credalent, or let your agent do it')).toBeNull();
  });

  it('shows the assistant strip only with a way to ask, with the page’s own question', async () => {
    const onAsk = vi.fn();
    render(
      <IntlProvider {...intl}>
        <Calibrate
          data={ready()}
          cards={cards()}
          draft={drafts()}
          canDraft={false}
          suggestion={{ view: { status: 'none' }, pending: false, error: null, onPropose: vi.fn(), onKeep: vi.fn() }}
          onAsk={onAsk}
        />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Why is the last candidate ranked where they are?' }));
    expect(onAsk).toHaveBeenCalledWith('Why is the last candidate ranked where they are?');
  });
});
