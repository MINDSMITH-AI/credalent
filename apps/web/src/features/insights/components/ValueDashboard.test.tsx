// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextStep, type BaselineView, type MetricReading, type MetricValue, type ThinRow } from '../domain/value.ts';
import { NorthStarCard } from './NorthStarCard.tsx';
import { NorthStarPanel } from './NorthStarPanel.tsx';
import { SupportingMetrics, type SupportingRow, type SupportingView } from './SupportingMetrics.tsx';
import { ThinEvidence } from './ThinEvidence.tsx';
import { ValueLegend } from './ValueLegend.tsx';

// AIV-P2-025 to 027: the value dashboard's cards over fixtures. Synthetic cast and ids only.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
/** A North Star row (label, bar, figure and marker) by its label. */
const barRow = (label: string) =>
  screen
    .getAllByText(label)
    .map((e) => e.parentElement)
    .find((p) => p?.className.includes('grid'));

const NYA = { basis: 'not_yet_available', value: null } as const;
const obs = (value: number, n: number, of: number, small = false): MetricValue => ({
  basis: 'observed',
  value,
  sample: { n, of },
  ...(small && { note: 'small_sample' as const }),
});
const proj = (value: number): MetricValue => ({ basis: 'projection', value, sample: { n: 5, of: 2, held: 3 } });
const rounds = { underWay: 1, held: 0 };
const illustrative = (value: number): MetricValue => ({ basis: 'baseline', value, note: 'illustrative_baseline' });

const northStar = (actual: MetricValue = NYA, baseline: MetricValue = illustrative(18)): MetricReading => ({
  key: 'interviews_per_completed_hire',
  actual,
  baseline,
  projection: proj(9.5),
});
const baselineView = (over: Partial<BaselineView> = {}): BaselineView => ({
  open: false,
  onOpenChange: vi.fn(),
  values: { value: '', source: '' },
  onChange: vi.fn(),
  errors: {},
  pending: false,
  failed: false,
  onSave: vi.fn(async () => undefined),
  ...over,
});

describe("Feature: Lists, figures and assistants respect a recruiter's group (AIV-P2-220)", () => {
  it('Scenario: Figures say what they cover. "Your group\'s jobs" for a recruiter in a group, and for no one else', () => {
    show(<ValueLegend groupJobsOnly />);
    expect(screen.getByText('Your group’s jobs')).toBeTruthy();
    cleanup();
    show(<ValueLegend />);
    expect(screen.queryByText('Your group’s jobs')).toBeNull();
    expect(screen.getByText('How values are labelled')).toBeTruthy();
  });
});

describe('Feature: Interviews per hire (AIV-P2-025)', () => {
  // SAFETY: mutation check: the headline's fallback "Not yet available" -> '0' -> this test failed
  it('Scenario: The North star band before the first hire says Not yet available, never a figure', () => {
    show(<NorthStarPanel reading={northStar()} />);
    expect(screen.getByRole('heading', { name: 'Interviews per hire: Not yet available' })).toBeTruthy();
    expect(
      screen.getByText('No hire has completed, so there is no actual figure. It appears when the first hire closes.'),
    ).toBeTruthy();
  });

  it('Scenario: Before the first hire', () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar()}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={baselineView()}
      />,
    );
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThan(0);
    for (const [label, value, basis] of [
      ['Baseline', 'about 18', 'Baseline'],
      ['Target', '12.6', 'Set from baseline'],
      ['Projection', '9.5', 'Projection'],
      ['Observed', '—', 'Not yet available'],
    ] as const) {
      const row = barRow(label);
      expect(row?.textContent).toContain(value);
      expect(row?.textContent).toContain(basis);
    }
  });

  // AIV-P1-801, R8: the card stretched to the metrics beside it and spread its bars over the empty space.
  it('is as tall as its content, whatever stands beside it', () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar()}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={null}
      />,
    );
    const card = screen.getByRole('region', { name: 'Interviews per hire' });
    expect(card.className).toContain('self-start');
    expect(card.innerHTML).not.toContain('justify-between gap-6');
  });

  it('Scenario: The explanation is honest about the baseline', () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar()}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={null}
      />,
    );
    expect(
      screen.getByText(
        'Current rounds point to about half the typical interview load, but that is an estimate. It rests on 5 interviews on 2 jobs with no hire yet, 3 of them already held. The baseline is an illustrative typical figure, not your own history.',
      ),
    ).toBeTruthy();
    // An interviewer (no baseline view) is not offered "Add your baseline".
    expect(screen.queryByRole('button', { name: 'Add your baseline' })).toBeNull();
  });

  it('Scenario: Adding our own baseline reads "Your baseline" and the recomputed pass line', () => {
    const own: MetricValue = { basis: 'baseline', value: 16, source: 'Last 6 hires, 2025' };
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar(NYA, own)}
        passLine={{ basis: 'baseline', value: 11.2 }}
        baseline={baselineView()}
      />,
    );
    const row = barRow('Your baseline');
    expect(row?.textContent).toContain('16');
    expect(row?.textContent).toContain('Baseline');
    expect(barRow('Target')?.textContent).toContain('11.2');
  });

  it('Scenario: Invalid baseline shows a field error', async () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar()}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={baselineView({ open: true, errors: { value: true, source: true } })}
      />,
    );
    expect(screen.getByText('Enter a number above 0.')).toBeTruthy();
    expect(screen.getByText('Say where the figure comes from.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Interviews per hire' }).getAttribute('aria-invalid')).toBe('true');
  });

  it('Scenario: After the first hire', () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar(obs(11, 11, 1, true))}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={null}
      />,
    );
    expect(barRow('Observed')?.textContent).toContain('11');
    // A target is labelled a target, not a baseline (AIV-P1-491).
    expect(barRow('Target')?.textContent).toBe('Target12.6Set from baseline');
    expect(barRow('Target')?.textContent).not.toContain('Baseline');
    show(<NorthStarPanel reading={northStar(obs(11, 11, 1, true))} />);
    expect(screen.getByRole('heading', { name: 'Interviews per hire: 11' })).toBeTruthy();
    expect(screen.getByText('1 hire, small sample. Observed.')).toBeTruthy();
  });
});

const supporting: MetricReading[] = [
  { key: 'shortlist_acceptance_rate', actual: obs(7 / 9, 7, 9, true), baseline: NYA, projection: NYA },
  { key: 'evidence_coverage', actual: obs(5 / 8, 5, 8, true), baseline: NYA, projection: NYA },
  { key: 'time_to_decision', actual: obs(6, 4, 4), baseline: NYA, projection: NYA },
  { key: 'candidates_interviewed_per_completed_hire', actual: NYA, baseline: illustrative(8), projection: proj(3.8) },
  { key: 'hiring_manager_hours_per_hire', actual: NYA, baseline: illustrative(24), projection: proj(7) },
];
const waitingPacks = [{ jobId: 'job-1', packId: 'pack-1' }];
const ready: SupportingView = {
  status: 'ready',
  rows: supporting.map((reading) => ({ reading, next: nextStep(reading, { declined: 2, thin: 3, waitingPacks }) })),
};
/** A metric's card by its label. */
const cardOf = (name: string) => screen.getByText(name).closest('div.flex-col') as HTMLElement;

describe('Feature: Supporting metrics with basis and next step (AIV-P2-026)', () => {
  it.each([
    ['Shortlist acceptance rate', ['78%', '7 of 9'], ['Observed', 'Small sample'], 'Review the 2 declined'],
    ['People with evidence', ['63%', '5 of 8'], ['Observed', 'Small sample'], 'Close 3 thin competencies'],
    ['Time to decision', ['6 days', '4 decisions'], ['Observed', 'No baseline recorded'], '1 decision pack is waiting'],
    [
      'Candidates interviewed per completed hire',
      ['3.8'],
      ['Projection', 'Baseline: about 8'],
      'Available after the first hire',
    ],
    ['Hiring owner hours per hire', ['7 h'], ['Projection', 'Baseline: about 24 h'], 'Available after the first hire'],
  ])('Scenario Outline: the card "%s" shows its value, basis and next step', (metric, values, bases, next) => {
    show(<SupportingMetrics view={ready} />);
    const card = cardOf(metric);
    for (const v of values) expect(card.textContent).toContain(v);
    for (const b of bases) expect(card.textContent).toContain(b);
    expect(card.textContent).toContain(next);
  });

  it('Scenario: A baseline-only metric shows the figure with Baseline and "Industry figure, not yours yet"', () => {
    const only: SupportingRow = {
      reading: { key: 'shortlist_acceptance_rate', actual: NYA, baseline: illustrative(0.8), projection: NYA },
      next: { key: 'none' },
    };
    show(<SupportingMetrics view={{ status: 'ready', rows: [only] }} />);
    const card = cardOf('Shortlist acceptance rate');
    expect(card.textContent).toContain('about 80%');
    expect(card.textContent).toContain('Baseline');
    expect(card.textContent).toContain('Industry figure, not yours yet');
  });

  it('Scenario: Hires performing at 6 months is Not yet available, with no figure', () => {
    show(<SupportingMetrics view={ready} />);
    const card = cardOf('Hires performing at 6 months');
    expect(card.textContent).toContain('Not yet available');
    expect(card.textContent).toContain('After the first hire reaches 6 months');
  });

  it('Scenario: Next step opens the right place', () => {
    show(<SupportingMetrics view={ready} />);
    expect(screen.getByRole('link', { name: '1 decision pack is waiting' }).getAttribute('href')).toBe(
      '/app/jobs/job-1/packs/pack-1',
    );
    expect(screen.getByRole('link', { name: 'Close 3 thin competencies' }).getAttribute('href')).toBe('#thin-evidence');
  });

  it('Scenario: Waiting packs link to all of them (AIV-P1-491)', () => {
    const two = [...waitingPacks, { jobId: 'job-2', packId: 'pack-2' }];
    const next = nextStep(supporting[2] as MetricReading, { declined: 0, thin: 0, waitingPacks: two });
    expect(next).toEqual({ key: 'packsWaiting', count: 2, href: '/app/packs?decision=waiting' });
  });

  it('Scenario: No hiring owner means no hours figure, with the reason, and never "0 h" (AIV-P1-491)', () => {
    const none: SupportingRow = {
      reading: {
        key: 'hiring_manager_hours_per_hire',
        actual: { ...NYA, note: 'no_owner_interview' },
        baseline: illustrative(24),
        projection: NYA,
      },
      next: { key: 'none' },
    };
    show(<SupportingMetrics view={{ status: 'ready', rows: [none] }} />);
    const card = cardOf('Hiring owner hours per hire');
    expect(card.textContent).toContain('Not yet available');
    expect(card.textContent).toContain('No hiring owner interview on a completed hire');
    expect(card.textContent).not.toMatch(/\b0 h/);
    expect(card.textContent).not.toContain('Observed');
  });

  // SAFETY: mutation check: the Kpi value `figure(...)` -> `figure(...) ?? '0'` -> this test failed
  it('Scenario: a metric with nothing at all says Not yet available, never a 0', () => {
    const empty: SupportingRow = {
      reading: { key: 'evidence_coverage', actual: NYA, baseline: NYA, projection: NYA },
      next: { key: 'none' },
    };
    show(<SupportingMetrics view={{ status: 'ready', rows: [empty] }} />);
    expect(cardOf('People with evidence').textContent).toContain('Not yet available');
    expect(screen.queryByText(/^0/)).toBeNull();
  });

  it('Scenario: Error state', async () => {
    const onRetry = vi.fn();
    show(<SupportingMetrics view={{ status: 'error', onRetry }} />);
    expect(screen.getByRole('alert').textContent).toContain('We could not load these metrics.');
    expect(screen.queryByText(/%/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const thin = (name: string, job: string, weight: number, backed: number): ThinRow => ({
  jobId: job,
  jobTitle: job,
  competencyId: name,
  name,
  weightPercent: weight,
  backed,
  of: 10,
  unbacked: ['p1'],
  candidates: [{ candidateId: 'p1', name: 'Daniel Novak' }],
});

describe('Feature: Thin evidence (AIV-P2-027)', () => {
  it('Scenario: Thin evidence is a gap to close', () => {
    const rows = [
      thin('Arabic and bilingual NLP', 'Senior AI Engineer', 10, 2),
      thin('Cost and reliability', 'Senior AI Engineer', 15, 3),
      thin('Stakeholder communication', 'Senior Product Manager, Payments', 10, 3),
    ];
    show(<ThinEvidence rows={rows} drafts={new Map()} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'Arabic and bilingual NLPSenior AI Engineer · weight 10%2 of 10 backed',
      'Cost and reliabilitySenior AI Engineer · weight 15%3 of 10 backed',
      'Stakeholder communicationSenior Product Manager, Payments · weight 10%3 of 10 backed',
    ]);
  });

  it('Scenario: Thin evidence is grouped by job, ten rows each with "Show all" (AIV-P1-491)', async () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) => thin(`Competency ${i + 1}`, 'Engineering Manager, Platform', 10, 2)),
      thin('Stakeholder communication', 'Senior Product Manager, Payments', 10, 3),
    ];
    show(<ThinEvidence rows={rows} drafts={new Map()} />);
    const summary = screen.getByRole('link', { name: '13 thin competencies across 2 jobs' });
    expect(summary.getAttribute('href')).toBe('#thin-job-Engineering Manager, Platform');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Engineering Manager, Platform',
      'Senior Product Manager, Payments',
    ]);
    expect(screen.getAllByRole('listitem')).toHaveLength(11);
    // Ten a page with the shared Pager (AIV-P1-694), not a "Show all".
    expect(screen.getByText('1–10 of 12')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('11–12 of 12')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('Scenario: Nothing thin', () => {
    show(<ThinEvidence rows={[]} drafts={new Map()} />);
    expect(screen.getByText('No thin competencies on jobs with an approved scoring guide.')).toBeTruthy();
  });
});

// AIV-P1-326: the metric table states one definition per metric, so no two read alike with different baselines.
describe('Feature: The Value dashboard tells the same story as the rest of the app (AIV-P1-326)', () => {
  it('Scenario: No duplicate or contradictory metrics: every label and definition is its own, approximations read "about"', () => {
    show(<SupportingMetrics view={ready} />);
    const labels = screen.getAllByText(
      /^(Shortlist acceptance|People with evidence|Time to decision|Candidates interviewed|Hiring owner hours)/,
    );
    expect(new Set(labels.map((l) => l.textContent)).size).toBe(supporting.length);
    expect(screen.queryByText('Interviews per hire')).toBeNull();
    expect(screen.queryByText(/~|or more/)).toBeNull();
    expect(screen.getAllByText(/^Baseline: about /)).toHaveLength(2);
  });

  it.each([
    [{ underWay: 1, held: 0 }, 'Interviews are under way on 1 job. The projection appears once they are counted.'],
    [{ underWay: 0, held: 2 }, 'Interviews have been held on 2 jobs. The projection appears once they are counted.'],
    [{ underWay: 0, held: 0 }, 'No interviews are scheduled on an open job yet, so there is no projection.'],
  ])('Scenario: Projection note follows real interview state %o, before a projection is counted', (state, note) => {
    show(
      <NorthStarCard
        rounds={state}
        reading={{ ...northStar(), projection: NYA }}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={null}
      />,
    );
    expect(screen.getByRole('region', { name: /Interviews per hire/ }).textContent).toContain(note);
    expect(screen.queryByText(/No interview rounds are under way yet/)).toBeNull();
  });
});

const classes = (root: ParentNode) => [...root.querySelectorAll('[class]')].map((e) => e.getAttribute('class') ?? '');

// AIV-P1-530: backed is the score colour, a quantity the data blue, never ink.
// SAFETY: mutation check: the observed bar back to bg-text -> this test failed
describe('Value charts use the score and data colours', () => {
  it('draws the North Star quantities in data blue', () => {
    const { container } = show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar(obs(10, 1, 1))}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={null}
      />,
    );
    const all = classes(container);
    expect(all.some((c) => c.includes('bg-data-blue'))).toBe(true);
    expect(all.some((c) => c.includes('border-data-blue'))).toBe(true);
    // Of the 16 px bar marks, only the pass line (a 2 px reference) is ink; the value-basis marker is a small square.
    expect(all.filter((c) => c.includes('h-4') && c.includes('bg-text') && !c.includes('w-0.5'))).toEqual([]);
  });

  // AIV-P1-694: the shared LevelMeter (neutral ink) draws the count, with its words beside it.
  it('draws the backed count of thin evidence as the shared LevelMeter', () => {
    const { container } = show(
      <ThinEvidence rows={[thin('Arabic NLP', 'Senior AI Engineer', 15, 2)]} drafts={new Map()} />,
    );
    expect(screen.getByText('2 of 10 backed')).toBeTruthy();
    const segments = [...container.querySelectorAll('span[aria-hidden="true"] > span')];
    expect(segments).toHaveLength(10);
    expect(segments.filter((s) => /(?:^| )bg-text(?![-\w/])/.test(s.className))).toHaveLength(2);
  });
});
