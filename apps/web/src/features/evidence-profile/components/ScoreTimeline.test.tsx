// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { HistoryView } from '../domain/history.ts';
import { ScoreTimeline } from './ScoreTimeline.tsx';

// Candidate profile redesign (board 5.2c): "How the score got here". Synthetic cast only (ids opaque).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (steps: HistoryView) =>
  render(
    <IntlProvider {...intl}>
      <ScoreTimeline steps={steps} headingId="history" />
    </IntlProvider>,
  );

const INTERVIEW: Extract<HistoryView[number], { kind: 'interview' }> = {
  kind: 'interview',
  interviewId: 'i-1',
  at: '2026-11-14T09:00:00.000Z',
  actor: { kind: 'you' },
  round: { round: 1, roundName: null },
  from: 55,
  to: 67,
  fromUpper: 80,
  changes: [
    {
      competencyId: 'c-llm',
      name: 'LLM systems in production',
      from: 'supporting',
      to: 'medium',
      rating: 'clearly_shown',
      note: 'Walked through the refusal path.',
    },
  ],
};
// Newest first, as the history is stored.
const STEPS: HistoryView = [
  INTERVIEW,
  {
    kind: 'assessed',
    at: '2026-11-12T09:00:00.000Z',
    actor: { kind: 'credalent' },
    from: 55,
    to: 58,
    cause: 'evidence',
  },
  { kind: 'assessed', at: '2026-11-10T09:00:00.000Z', actor: { kind: 'credalent' }, from: null, to: 55, cause: null },
];

describe('Scenario: How the score got here', () => {
  it('one assessment shows its score and date, no change from itself', () => {
    show(STEPS.slice(-1));
    expect(screen.queryByText('55 → 55')).toBeNull();
    expect(screen.queryByText('on one day')).toBeNull();
    expect(screen.getAllByText('10 November 2026').length).toBeGreaterThan(1);
  });

  it('runs from the first step to the last, with the span in days and the backed score only', () => {
    show(STEPS);
    expect(screen.getByRole('heading', { level: 2, name: 'How the score got here' })).toBeTruthy();
    expect(screen.getAllByText('55 → 67')).toHaveLength(2); // the header, and the open last step
    screen.getByText('in 4 days');
    screen.getByRole('img', { name: 'Score over time, backed by evidence: 55, 58, 67' });
    const steps = within(screen.getByRole('list', { name: 'Steps of the score' })).getAllByRole('button');
    expect(steps.map((b) => b.textContent)).toEqual([
      expect.stringContaining('First assessment'),
      expect.stringContaining('Evidence'),
      expect.stringContaining('Round 1'),
    ]);
  });

  it('opens the last step, and a click on another shows its own words and source', () => {
    show(STEPS);
    const [cv, , round] = within(screen.getByRole('list', { name: 'Steps of the score' })).getAllByRole('button');
    expect(round?.getAttribute('aria-pressed')).toBe('true');
    screen.getByText(/^LLM systems in production: Supporting to Medium\./);
    screen.getByText('+12 points');
    screen.getByText('Source: the interviewer’s scorecard');
    fireEvent.click(cv as HTMLElement);
    expect(cv?.getAttribute('aria-pressed')).toBe('true');
    screen.getByText('First assessment against the scoring guide, with evidence already mapped.');
    screen.getByText('Starting point');
    screen.getByText('Source: evidence mapped to the scoring guide');
    expect(screen.queryByText('Source: the CV')).toBeNull();
  });

  it('a step that moved the score down says so in words, never by colour alone', () => {
    show([{ ...INTERVIEW, from: 67, to: 60, changes: [] }]);
    screen.getByText('−7 points');
  });

  // SAFETY: mutation check: `to === 0` dropped from the "CV read" test -> this test failed
  it('"CV read", sourced to the CV, only where nothing is backed yet', () => {
    show([
      {
        kind: 'assessed',
        at: '2026-11-10T09:00:00.000Z',
        actor: { kind: 'credalent' },
        from: null,
        to: 0,
        cause: null,
      },
    ]);
    screen.getByText('Source: the CV');
    expect(screen.getAllByText('CV read').length).toBeGreaterThan(0);
  });
});

// AIV-P1-530: the line is the backed score. SAFETY: mutation check: stroke-text -> this test failed
it('draws the score line and its points in the score colour, never ink', () => {
  const { container } = show(STEPS);
  expect(container.querySelector('polyline')?.getAttribute('class')).toBe('stroke-score-fill');
  for (const point of container.querySelectorAll('circle'))
    expect(point.getAttribute('class')).toContain('stroke-score-fill');
});

describe('Scenario: Score timeline icons are never clipped (AIV-P1-530)', () => {
  // jsdom lays nothing out: this holds the cause (an outline drawn outside the circle, clipped by the scroller) out, and
  // the PR's screenshots show the icons whole.
  it('outlines each of many steps inside its circle', () => {
    const many: HistoryView = Array.from({ length: 14 }, (_, i) => ({
      kind: 'assessed',
      at: `2026-11-${String(14 - i).padStart(2, '0')}T09:00:00.000Z`,
      actor: { kind: 'credalent' },
      from: i === 13 ? null : 50,
      to: 50,
      cause: 'evidence',
    }));
    show(many);
    const steps = within(screen.getByRole('list', { name: /step/i })).getAllByRole('button');
    expect(steps).toHaveLength(14);
    for (const step of steps) {
      const circle = step.querySelector('span');
      expect(circle?.className).toContain('border-2');
      expect(circle?.className).not.toMatch(/\bring-/);
    }
  });
});
