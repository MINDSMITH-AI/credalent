// @vitest-environment jsdom
import type { JobHeader as Header, RubricVersion } from '@credalent/jobs';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { jobHeaderView, type CalibrationProgress, type JobFacts, type JobPage } from '../domain/jobHeader.ts';
import type { ChangeOwnerView } from '../domain/hiringOwner.ts';
import { ChangeHiringOwner } from './ChangeHiringOwner.tsx';
import { JobHeader } from './JobHeader.tsx';

afterEach(cleanup);

const NOW = new Date('2026-11-20T09:00:00.000Z');

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const version = (n: number, status: RubricVersion['status']) => ({ version: n, status }) as RubricVersion;
const header = (title: string, approved: RubricVersion | null, latest: RubricVersion) =>
  ({
    job: { id: 'j1', title, team: 'Engineering', location: 'DIFC, Dubai', stage: 'open' },
    approved,
    latest,
    publicSlug: null,
  }) as unknown as Header;
const qa = header('QA Automation Engineer', version(1, 'approved'), version(1, 'approved'));

const status = () => screen.queryAllByText(/^(Open|Closed)$/).map((badge) => badge.textContent);

const show = (
  client: string | null,
  {
    h = qa,
    calibration = null as CalibrationProgress | null,
    imported = 11,
    assessed = 10,
    backed = 4,
    round = null as JobFacts['round'],
    current = 'candidates' as JobPage,
  } = {},
) =>
  render(
    <IntlProvider {...intl}>
      <JobHeader
        view={jobHeaderView(
          h,
          'Head of Engineering',
          null,
          client,
          {
            imported,
            assessed,
            backed,
            round,
            packReady: false,
            decided: false,
          },
          calibration,
          NOW,
        )}
        current={current}
      />
    </IntlProvider>,
  );
const steps = () => within(screen.getByRole('navigation', { name: 'Stages of this job' })).getAllByRole('link');
/** The meta line under the title, its separators drawn as dots. */
const meta = () => screen.getByText('Engineering').parentElement?.textContent?.replace(/\s+/g, ' ');

// AIV-P1-801, R21
it('with no team and no location the line starts with its first fact, never a separator', () => {
  const bare = { ...qa, job: { ...qa.job, team: null, location: null } } as Header;
  show(null, { h: bare });
  const line = screen.getByText('Hiring owner: Head of Engineering').parentElement?.textContent ?? '';
  expect(line.trim()).toMatch(/^Hiring owner/);
  expect(line).not.toMatch(/·\s*·/);
});

describe('JobHeader: application days (AIV-P3-017)', () => {
  const days = { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' };
  const at = (published: boolean, now: string) =>
    render(
      <IntlProvider {...intl}>
        <JobHeader
          view={jobHeaderView(
            { ...qa, job: { ...qa.job, published, ...days } },
            null,
            null,
            null,
            { imported: 0, assessed: 0, backed: 0, round: null, packReady: false, decided: false },
            null,
            new Date(now),
          )}
          current="rubric"
        />
      </IntlProvider>,
    );

  it('a published job reads when applications open, then close, then that they closed', () => {
    at(true, '2026-12-13T12:00:00+04:00');
    expect(screen.getByText('Applications open 14 December 2026')).toBeDefined();
    cleanup();
    at(true, '2026-12-20T12:00:00+04:00');
    expect(screen.getByText('Applications close 31 December 2026')).toBeDefined();
    cleanup();
    at(true, '2027-01-02T12:00:00+04:00');
    expect(screen.getByText('Applications closed')).toBeDefined();
  });

  it('an unpublished job says nothing about them', () => {
    at(false, '2026-12-20T12:00:00+04:00');
    expect(screen.queryByText(/^Applications/)).toBeNull();
  });
});

describe('JobHeader (AIV-P1-100, AIV-P1-255, AIV-P1-337)', () => {
  it('QA Automation Engineer: six numbered steps in order, each with a state word, Evidence Now, Ranking viewed', () => {
    show(null);
    const links = steps();
    expect(links.map((l) => l.textContent)).toEqual([
      '1. Scoring guide Done',
      '2. Add CVs 11 · Done',
      '3. Evidence 10 assessed · Now',
      '4. Ranking 10 ranked · In progress',
      '5. Interviews Not started',
      '6. Decision Not started',
    ]);
    // A done step draws a tick; the others a dot or an empty ring, never the icon alone.
    expect(links.map((l) => l.querySelectorAll('svg').length)).toEqual([1, 1, 0, 0, 0, 0]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(
      ['rubric', 'import', 'evidence', 'candidates', 'interviews', 'pack'].map((p) => `/app/jobs/j1/${p}`),
    );
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toEqual([links[3]]);
    // The scoring guide's state is the header's chip, not a line in the step bar.
    expect(screen.getByRole('navigation', { name: 'Stages of this job' }).textContent).not.toMatch(/version/i);
    expect(screen.getByText('Approved')).toBeTruthy();
  });

  it('Calibrate is not a step: "Calibrate with AI" is on Ranking (owner, 19 Dec 2026)', () => {
    show(null, { calibration: { agreed: 4, of: 6 } });
    expect(steps().some((l) => /Calibrate/.test(l.textContent ?? ''))).toBe(false);
  });

  it("one name per step: the breadcrumb and the heading say the current step's name", () => {
    show(null);
    // AIV-P1-530: the Ranking page asks its own question as its heading, so the header draws none.
    expect(screen.queryByRole('heading', { level: 2, name: 'Ranking' })).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('Ranking')).toBeTruthy();
  });

  // mutation check: dropped the `current !== 'import'` guard -> this test failed (two "Add CVs" headings).
  it.each([
    ['import', 'Add CVs'],
    ['calibrate', 'Calibrate'],
    ['pack', 'Decision'],
  ] as const)('leaves the heading to the %s page, which draws its own', (current, name) => {
    show(null, { current });
    expect(screen.queryByRole('heading', { level: 2, name })).toBeNull();
  });

  it('the job description page has its own heading and an Edit button, and no step is current', () => {
    let edits = 0;
    render(
      <IntlProvider {...intl}>
        <JobHeader
          view={jobHeaderView(
            qa,
            'Head of Engineering',
            null,
            null,
            {
              imported: 11,
              assessed: 10,
              backed: 0,
              round: null,
              packReady: false,
              decided: false,
            },
            null,
            NOW,
          )}
          current="rubric"
          onDescription
          onEditDescription={() => edits++}
        />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Job description' })).toBeTruthy();
    expect(steps().filter((l) => l.getAttribute('aria-current') === 'page')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(edits).toBe(1);
  });

  it("AIV-P1-279: the job's Now step draws an ink dot, with its word", () => {
    show(null);
    expect(steps()[2]?.querySelector('[data-state="current"] > span')).toBeTruthy();
  });

  it('AIV-P1-479: Evidence is Done once every assessed person is backed; the word "Current" is never on a tab', () => {
    show(null, { backed: 10, round: { n: 1, name: null, submitted: 0, done: false } });
    expect(steps().map((l) => l.textContent)).toEqual([
      '1. Scoring guide Done',
      '2. Add CVs 11 · Done',
      '3. Evidence 10 assessed · Done',
      '4. Ranking 10 ranked · In progress',
      '5. Interviews Round 1 · Now',
      '6. Decision Not started',
    ]);
    expect(document.body.textContent).not.toMatch(/Current/);
  });

  it('AIV-P1-279: Interviews reads "Interviews · Round 1"; its only scorecard in, Round 1 is done and Decision is Now', () => {
    show(null, { backed: 10, round: { n: 1, name: null, submitted: 1, done: true } });
    expect(steps()[4]?.textContent).toBe('5. Interviews Round 1 · Done');
    expect(steps()[5]?.textContent).toBe('6. Decision Now');
  });

  // AIV-P1-479 "Tabs that need approval are locked, with a reason".
  it('a draft scoring guide: Evidence, Ranking and Decision are Locked with the reason; Add CVs and Interviews are open', () => {
    const draft = header('Senior Product Designer', null, version(1, 'draft'));
    show(null, { h: draft, imported: 0, assessed: 0, current: 'rubric' });
    expect(steps().map((l) => l.textContent)).toEqual([
      '1. Scoring guide Now',
      '2. Add CVs Open before approval',
      '3. Evidence Locked',
      '4. Ranking Locked',
      '5. Interviews Open before approval',
      '6. Decision Locked',
    ]);
    expect(steps().filter((l) => l.title === 'Starts once the scoring guide is approved.')).toHaveLength(3);
    // Each locked tab draws a lock icon, never the word alone.
    expect(steps()[2]?.querySelector('[data-state="locked"] svg')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Stages of this job' }).textContent).not.toMatch(/version/i);
    expect(screen.getByText('Draft, needs approval')).toBeTruthy();
    expect(screen.queryByText('Draft', { exact: true })).toBeNull();
  });

  it('an in-house job ends its subtitle on the assessed count, an agency job on its client', () => {
    show(null);
    expect(meta()).toBe('Engineering · DIFC, Dubai · Hiring owner: Head of Engineering · 10 candidates assessed');
    cleanup();
    show('Falcon Pay');
    expect(meta()).toBe('Engineering · DIFC, Dubai · Hiring owner: Head of Engineering · Client: Falcon Pay');
  });

  it('a job with no hiring owner and an open invitation reads "invited …, not yet accepted" (AIV-P1-280)', () => {
    const view = jobHeaderView(
      qa,
      null,
      null,
      null,
      {
        imported: 11,
        assessed: 10,
        backed: 0,
        round: null,
        packReady: false,
        decided: false,
      },
      null,
      NOW,
    );
    render(
      <IntlProvider {...intl}>
        <JobHeader view={view} current="rubric" invitedOwner="Huda Client" />
      </IntlProvider>,
    );
    expect(meta()).toBe(
      // The scoring guide step ends on what the page is for (R-Rubric artboard, AIV-P1-508).
      'Engineering · DIFC, Dubai · Hiring owner: invited Huda Client, not yet accepted · 10 candidates assessed',
    );
    // On its own line, so the meta line never ends on a separator; one badge for a draft job.
    expect(screen.getByText('The scoring guide every candidate is scored against.').tagName).toBe('P');
  });
});

// AIV-P1-278 "Add CVs stays in the header", on every step of the job but Add CVs itself.
const withAddCvs = (current: JobPage) =>
  render(
    <IntlProvider {...intl}>
      <JobHeader
        view={jobHeaderView(
          qa,
          'Head of Engineering',
          null,
          null,
          {
            imported: 11,
            assessed: 10,
            backed: 0,
            round: null,
            packReady: false,
            decided: false,
          },
          null,
          NOW,
        )}
        current={current}
        addCvs={<button type="button">Add CVs</button>}
      />
    </IntlProvider>,
  );

describe('JobHeader: Add CVs on every step', () => {
  // mutation check: ADD_CVS_PAGES back to ['rubric', 'candidates'] -> this test failed (evidence had none).
  it.each(['rubric', 'evidence', 'candidates', 'calibrate', 'interviews', 'pack'] as const)(
    'shows it on %s',
    (page) => {
      withAddCvs(page);
      expect(screen.getByRole('button', { name: 'Add CVs' })).toBeTruthy();
    },
  );

  it('leaves it out on the Add CVs page itself', () => {
    withAddCvs('import');
    expect(screen.queryByRole('button', { name: 'Add CVs' })).toBeNull();
  });
});

const closedView = (stage: 'closed' | 'decision') =>
  jobHeaderView(
    { ...qa, job: { ...qa.job, stage } },
    null,
    null,
    null,
    { imported: 0, assessed: 0, backed: 0, round: null, packReady: false, decided: false },
    null,
    new Date('2026-12-13T12:00:00+04:00'),
  );

describe('JobHeader: a closed job (AIV-P1-478)', () => {
  it('Scenario: Every tab says the job is closed', () => {
    render(
      <IntlProvider {...intl}>
        <JobHeader view={closedView('closed')} current="candidates" />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe('This job is closed. Reopen it to make changes.');
    cleanup();
    render(
      <IntlProvider {...intl}>
        <JobHeader view={closedView('decision')} current="candidates" />
      </IntlProvider>,
    );
    expect(screen.queryByText('This job is closed. Reopen it to make changes.')).toBeNull();
  });
});

// AIV-P1-530: six equal steps. SAFETY: mutation check: grid back to flex -> this test failed
describe('The step bar has six equal columns', () => {
  it('lays the six steps on equal grid tracks, the current one outlined in cobalt', () => {
    show(null);
    const list = within(screen.getByRole('navigation', { name: 'Stages of this job' })).getByRole('list');
    expect(list.className).toContain('grid-flow-col');
    expect(list.className).toContain('auto-cols-[minmax(8rem,1fr)]');
    expect(list.children).toHaveLength(6);
    expect(steps()[3]?.className).toContain('border-action');
    expect(steps().filter((step) => step.className.includes('border-action'))).toHaveLength(1);
  });
});

const control = (options: { userId: string; name: string }[]) =>
  render(
    <IntlProvider {...intl}>
      <ChangeHiringOwner
        view={{ open: false, preview: { gains: null, loses: null } } as ChangeOwnerView}
        options={options}
        hasOwner={false}
        jobTitle="Senior AI Engineer"
      />
    </IntlProvider>,
  );

// AIV-P1-097, AIV-P1-165: a solo recruiter is not nagged about a hiring owner.
describe('ChangeHiringOwner', () => {
  it('offers "Assign one" only when the workspace has a hiring owner to assign', () => {
    control([]);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    control([{ userId: 'u1', name: 'Huda Al Mansoori' }]);
    expect(screen.getByRole('button', { name: 'Assign one' })).toBeTruthy();
  });
});

describe('Scenario: The header says whether the job is open or closed (AIV-P1-711)', () => {
  it('reads Open on an approved job, Closed on a closed one, and only its scoring guide state on a draft', () => {
    show(null);
    expect(status()).toEqual(['Open']);
    cleanup();
    show(null, { h: { ...qa, job: { ...qa.job, stage: 'closed' } } });
    expect(status()).toEqual(['Closed']);
    cleanup();
    show(null, { h: header('Senior Product Designer', null, version(1, 'awaiting_approval')) });
    expect(status()).toEqual([]);
  });
});

// AIV-P1-775 (F8)
describe('Scenario: Work mode after creation', () => {
  it('shows the work mode in the header', () => {
    show(null, { h: { ...qa, job: { ...qa.job, workPattern: 'hybrid' } } });
    expect(meta()).toContain('DIFC, Dubai · Hybrid ·');
  });
});
