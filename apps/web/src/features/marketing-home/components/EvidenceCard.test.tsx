/** @vitest-environment jsdom */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { EvidenceCard } from './EvidenceCard.tsx';

// Motion reads the reduced-motion preference once per process; each test stubs matchMedia, so read it on every call.
vi.mock('motion/react', async (actual) => ({
  ...(await actual<typeof import('motion/react')>()),
  useReducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
}));

const labels = {
  name: 'Hessa Al Mazrouei',
  role: 'QA Automation Engineer · rank 1 of 38',
  scoreName: 'Backed score 72, up to 85 if her open claim holds',
  backed: '72 backed by evidence',
  caption: '72 backed by evidence · up to 85 if her open claim holds',
  upTo: 'up to 85 if her open claim holds',
  unavailable: 'Score cannot be shown',
  competency: 'Test automation design',
  weight: '· weight 35%',
  strength: 'Strong',
  provenance: 'Confirmed by a second source',
  markLabel: 'cited evidence',
  sources: 'Sources',
  sourceRepo: 'hessa.credalent.example/checkout-e2e',
  sourceCi: 'CI history, checked 12 Nov',
  synthetic: 'Illustrative candidate, synthetic data.',
  sample: 'Sample',
  view: 'View evidence',
  close: 'Close',
  question: 'What did you test?',
  limit: 'One skill',
  unit: '/ 100',
  backedTitle: 'Backed by evidence',
  summary: 'The suite caught 23 regressions.',
};
const evidence = 'In the repository checkout-e2e she wrote 148 of 171 test cases.';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Scenario: Reduced motion shows the final state', () => {
  // SAFETY: mutation check: removed the backed and conditional scores from the ring label -> both score tests failed.
  // SAFETY: mutation check: removed the reducedMotion guard in playsIntro -> this test failed (stage ready)
  // SAFETY: mutation check: emptied the ring's label (scoreName) -> both score tests failed
  it('shows 72 at once, with the fixed accessible name and the cited words highlighted', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    // An observer that never fires: had the intro started, the card would sit in stage "ready".
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const { container } = render(
      <EvidenceCard
        backed={72}
        upTo={85}
        evidence={evidence}
        citations={[{ start: 35, end: 62, sourceId: 'checkout-e2e' }]}
        labels={labels}
      />,
    );
    const score = screen.getByRole('img', { name: labels.scoreName });
    expect(score.textContent).toMatch(/^72/);
    expect(container.querySelector('[data-stage]')?.getAttribute('data-stage')).toBe('final');
    expect(container.querySelector('mark')?.textContent).toContain('wrote 148 of 171 test cases');
    expect(screen.getByText(labels.sample)).toBeTruthy();
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: labels.view });
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText(labels.synthetic)).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByText(labels.sourceRepo)).toBeTruthy();
    expect(screen.getByText(labels.sourceCi)).toBeTruthy();
    expect(screen.getByText(labels.question)).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe('Scenario: The website prints the final number (AIV-P1-328, D-23)', () => {
  // D-23 reproduced first: before this fix the number counted up from 0, so a capture before the count-up ended read
  // below the caption's 72 (this test read 0 in stage "ready").
  // SAFETY: mutation check: score.set(0) put back before the intro -> this test failed (the number read 0)
  it('with motion allowed, only the arc animates: the number reads 72 before and during the intro', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    let fire: (() => void) | undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          fire = () => callback([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const { container } = render(
      <EvidenceCard backed={72} upTo={85} evidence={evidence} citations={[]} labels={labels} />,
    );
    const score = screen.getByRole('img', { name: labels.scoreName });
    expect(container.querySelector('[data-stage]')?.getAttribute('data-stage')).toBe('ready');
    expect(score.textContent).toMatch(/^72/);
    act(() => fire?.());
    expect(container.querySelector('[data-stage]')?.getAttribute('data-stage')).toBe('play');
    expect(score.textContent).toMatch(/^72/);
  });
});
