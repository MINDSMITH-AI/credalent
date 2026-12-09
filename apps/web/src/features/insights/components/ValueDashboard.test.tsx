// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextStep, type BaselineView, type MetricReading, type MetricValue, type ThinRow } from '../domain/value.ts';
import { NorthStarCard } from './NorthStarCard.tsx';
import { SupportingMetrics, type SupportingRow, type SupportingView } from './SupportingMetrics.tsx';
import { ThinEvidence } from './ThinEvidence.tsx';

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
const proj = (value: number): MetricValue => ({ basis: 'projection', value, sample: { n: 1, of: 1 } });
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

describe('Feature: Interviews per completed hire (AIV-P2-025)', () => {
  it('Scenario: Before the first hire', () => {
    show(
      <NorthStarCard
        rounds={rounds}
        reading={northStar()}
        passLine={{ basis: 'baseline', value: 12.6 }}
        baseline={baselineView()}
      />,
    );
    const card = screen.getByRole('region', { name: /Interviews per completed hire/ });
    expect(
      within(card).getByText(
        'No hire has completed, so there is no actual figure. It appears when the first hire closes.',
      ),
    ).toBeTruthy();
    expect(within(card).getAllByText('Not yet available').length).toBeGreaterThan(0);
    for (const [label, value, basis] of [
      ['Baseline', 'about 18', 'Baseline'],
      ['Target', '12.6', 'Baseline'],
      ['Projection', '9.5', 'Projection'],
      ['Observed', '—', 'Not yet available'],
    ] as const) {
      const row = barRow(label);
      expect(row?.textContent).toContain(value);
      expect(row?.textContent).toContain(basis);
    }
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
        'Current rounds point to about half the typical interview load, but that is an estimate. It rests on 1 interview on 1 job with rounds under way. The baseline is an illustrative typical figure, not your own history.',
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
    expect(screen.getByRole('textbox', { name: 'Interviews per completed hire' }).getAttribute('aria-invalid')).toBe(
      'true',
    );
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
    expect(screen.getByText('1 hire, small sample')).toBeTruthy();
    expect(barRow('Observed')?.textContent).toContain('11');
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
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });
const cells = (name: string) =>
  within(rowOf(name))
    .getAllByRole('cell')
    .map((c) => c.textContent);

describe('Feature: Supporting metrics with basis and next step (AIV-P2-026)', () => {
  it.each([
    ['Shortlist acceptance rate', ['78%', '7 of 9'], ['Observed', 'Small sample'], 'Review the 2 declined'],
    ['Evidence found', ['63%', '5 of 8'], ['Observed', 'Small sample'], 'Close 3 thin competencies'],
    ['Time to decision', ['6 days', '4 decisions'], ['Observed', 'No baseline recorded'], '1 decision pack is waiting'],
    [
      'Candidates interviewed per completed hire',
      ['—'],
      ['Projection', '3.8', 'Baseline: about 8'],
      'Available after the first hire',
    ],
    [
      'Hiring owner hours per hire',
      ['—'],
      ['Projection', '7 h', 'Baseline: about 24 h'],
      'Available after the first hire',
    ],
  ])('Scenario Outline: the row "%s" shows its value, basis and next step', (metric, values, bases, next) => {
    show(<SupportingMetrics view={ready} />);
    const [, value, basis, step] = cells(metric);
    for (const v of values) expect(value).toContain(v);
    for (const b of bases) expect(basis).toContain(b);
    expect(step).toBe(next);
  });

  it('Scenario: A projection is never in the value column', () => {
    show(<SupportingMetrics view={ready} />);
    const [, value, basis] = cells('Hiring owner hours per hire');
    expect(value).toBe('—Not yet available');
    expect(basis).toContain('Projection7 h');
  });

  it('Scenario: Next step opens the right place', () => {
    show(<SupportingMetrics view={ready} />);
    expect(screen.getByRole('link', { name: '1 decision pack is waiting' }).getAttribute('href')).toBe(
      '/app/jobs/job-1/packs/pack-1',
    );
    expect(screen.getByRole('link', { name: 'Close 3 thin competencies' }).getAttribute('href')).toBe('#thin-evidence');
  });

  it('Scenario: metrics with nothing at all collapse into one Not yet available line and no table', () => {
    const empty: SupportingRow = {
      reading: { key: 'evidence_coverage', actual: NYA, baseline: NYA, projection: NYA },
      next: { key: 'none' },
    };
    show(<SupportingMetrics view={{ status: 'ready', rows: [empty] }} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('No metrics yet.')).toBeNull();
    expect(screen.getByText('Not yet available').parentElement?.textContent).toContain('Evidence found');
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
    expect(
      screen.getByText(
        'Competencies backed by real work for 3 or fewer of the top 10 candidates. Thin evidence is a gap to close, not a reason to reject.',
      ),
    ).toBeTruthy();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'Arabic and bilingual NLPSenior AI Engineer · weight 10%2 of 10 backed',
      'Cost and reliabilitySenior AI Engineer · weight 15%3 of 10 backed',
      'Stakeholder communicationSenior Product Manager, Payments · weight 10%3 of 10 backed',
    ]);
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
    const rows = screen.getAllByRole('row').slice(1);
    const labels = rows.map((r) => within(r).getAllByRole('cell')[0]?.textContent);
    expect(new Set(labels).size).toBe(supporting.length);
    expect(labels).not.toContain('Interviews per completed hire');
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
    expect(screen.getByRole('region', { name: /Interviews per completed hire/ }).textContent).toContain(note);
    expect(screen.queryByText(/No interview rounds are under way yet/)).toBeNull();
  });
});
