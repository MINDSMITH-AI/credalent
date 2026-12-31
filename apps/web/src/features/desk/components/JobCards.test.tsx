// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JobCard } from '../domain/desk.ts';
import { JobCards } from './JobCards.tsx';

// AIV-P1-266: "Your jobs" on My desk. Synthetic jobs and clients.

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (jobs: JobCard[]) =>
  render(
    <IntlProvider {...intl}>
      <JobCards jobs={jobs} demo={null} switchTo={async () => {}} />
    </IntlProvider>,
  );

const QA: JobCard = {
  jobId: 'qa',
  title: 'QA Automation Engineer',
  client: 'Falcon Pay',
  cvs: 21,
  assessed: 11,
  best: { backed: 82, upTo: 90 },
  counts: { interview: 3, verifyFirst: 2, maybe: 6, moreEvidence: 10 },
  stages: { toAssess: 0, assessing: 0, interview: 0, round2: 0, hired: 0, notAdvanced: 0, saved: 0, withdrawn: 0 },
  coverage: { backed: 6, claim: 3, unknown: 1 },
  next: { kind: 'sendShortlist', packId: 'p1' },
};

const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

describe('Scenario: A job title goes straight to the job', () => {
  // SAFETY: mutation check: Title rendered as plain text -> failed
  it('links the title of an assessed job and of one nobody is assessed on to its candidates', () => {
    show([QA, { ...QA, jobId: 'new', title: 'Data Analyst', best: null, next: { kind: 'addCvs' } }]);
    expect(href('QA Automation Engineer')).toBe('/app/jobs/qa/candidates');
    expect(href('Data Analyst')).toBe('/app/jobs/new/candidates');
  });
});

describe('Scenario: Her jobs, each with its highest score and one next action', () => {
  it('"82 of 100 · up to 90", "Falcon Pay · 21 CVs", "3 to interview · 2 to verify" and "Send shortlist"', () => {
    show([QA]);
    const card = screen.getByRole('heading', { level: 3 }).closest('li') as HTMLElement;
    expect(within(card).getByRole('heading', { level: 3 }).textContent).toBe('QA Automation Engineer');
    // AIV-P1-328: one notation, never "82% best".
    expect(
      within(card).getByRole('img', { name: '82 of 100 backed by evidence · up to 90 if claims hold' }),
    ).toBeTruthy();
    expect(card.textContent).toContain('Highest score');
    expect(card.textContent).not.toMatch(/%|best/);
    expect(card.textContent).toContain('Falcon Pay · 21 CVs · 11 assessed');
    expect(card.textContent).toContain('3 to interview · 2 to verify');
    expect(
      within(card).getByRole('link', { name: 'Send shortlist: QA Automation Engineer' }).getAttribute('href'),
    ).toBe('/app/jobs/qa/packs/p1');
  });

  it('each bucket count says its bucket in words, beside a legend of words: never colour alone', () => {
    show([QA]);
    expect(
      screen.getByRole('img', {
        name: '6 backed, 3 claim, 1 unknown',
      }),
    ).toBeTruthy();
    // AIV-P1-379: each card’s own legend, with icon, word and count.
    const items = within(screen.getByRole('list', { name: 'Suggestions' })).getAllByRole('listitem');
    expect(items.map((l) => l.textContent)).toEqual(['Interview 3', 'Verify first 2', 'Maybe 6', 'Needs evidence 10']);
    expect(items.every((l) => l.querySelector('svg[aria-hidden="true"]'))).toBe(true);
    expect(
      within(screen.getByRole('heading', { level: 3 }).closest('li') as HTMLElement).getByText('Observed'),
    ).toBeTruthy();
  });

  // SAFETY: mutation check: the legend listed buckets at 0 -> this test failed ("Interview 0" shown).
  it.each([
    [0, ['Verify first 2']],
    [4, ['Interview 4', 'Verify first 2']],
  ])('lists "Interview" only above 0 (%i)', (interview, expected) => {
    show([{ ...QA, counts: { interview, verifyFirst: 2, maybe: 0, moreEvidence: 0 } }]);
    const items = within(screen.getByRole('list', { name: 'Suggestions' })).getAllByRole('listitem');
    expect(items.map((l) => l.textContent)).toEqual(expected);
  });

  it('a job nobody is assessed on is a compact card: title, one line, one action, no ring, bar or legend', () => {
    show([
      {
        ...QA,
        best: null,
        cvs: 0,
        assessed: 0,
        coverage: { backed: 6, claim: 3, unknown: 1 },
        counts: { interview: 0, verifyFirst: 0, maybe: 0, moreEvidence: 0 },
        next: { kind: 'addCvs' },
      },
    ]);
    const card = screen.getByRole('heading', { level: 3 }).closest('li') as HTMLElement;
    expect(card.textContent).toBe('QA Automation EngineerNo one assessed yetAdd CVs');
    expect(within(card).queryByRole('img')).toBeNull();
    expect(within(card).queryByRole('list')).toBeNull();
  });

  it('each next action names its job and opens the right page', () => {
    show([
      { ...QA, jobId: 'ai', title: 'Senior AI Engineer', next: { kind: 'decideRound2', packId: 'p2' } },
      { ...QA, jobId: 'pm', title: 'Senior Product Manager', client: null, next: { kind: 'reviewTop', count: 3 } },
      { ...QA, jobId: 'sb', title: 'Staff Backend Engineer', next: { kind: 'askProof', count: 3 } },
      {
        ...QA,
        jobId: 'pd',
        title: 'Senior Product Designer',
        best: null,
        cvs: 0,
        assessed: 0,
        counts: { interview: 0, verifyFirst: 0, maybe: 0, moreEvidence: 0 },
        next: { kind: 'addCvs' },
      },
    ]);
    expect(href('Decide Round 2: Senior AI Engineer')).toBe('/app/jobs/ai/packs/p2');
    expect(href('Review top 3: Senior Product Manager')).toBe('/app/jobs/pm/candidates');
    expect(href('Request evidence from 3: Staff Backend Engineer')).toBe('/app/jobs/sb/candidates');
    expect(href('Add CVs: Senior Product Designer')).toBe('/app/jobs/pd/import');
    // No client: the CVs alone. Nobody assessed: no figure, never a made-up 0 (AGENTS.md 1.7).
    expect(screen.getByText('21 CVs · 11 assessed')).toBeTruthy();
    expect(screen.getByText('No one assessed yet')).toBeTruthy();
  });

  it('no open job: "No open jobs yet." and no legend', () => {
    show([]);
    expect(screen.getByText('No open jobs yet.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

const showEmpty = (
  demo: { workspaceId: string; name: string } | null,
  switchTo = vi.fn(async (_workspaceId: string) => {}),
) => {
  render(
    <IntlProvider {...intl}>
      <JobCards jobs={[]} demo={demo} switchTo={switchTo} />
    </IntlProvider>,
  );
  return switchTo;
};

// AIV-P1-295: the empty desk’s line to the demo workspace, a button posting the switch (never a link with an id).
describe('Scenario: An empty workspace points to the demo workspace', () => {
  const LINE = 'See a filled job in the demo workspace Meridian Talent';
  it('a button named with the whole sentence, under "No open jobs yet.", that switches to the demo workspace', async () => {
    const switchTo = showEmpty({ workspaceId: 'w-meridian', name: 'Meridian Talent' });
    expect(screen.getByText('No open jobs yet.')).toBeTruthy();
    const line = screen.getByRole('button', { name: LINE });
    expect(line.getAttribute('type')).toBe('submit');
    expect(screen.queryByRole('link')).toBeNull();
    expect(switchTo).not.toHaveBeenCalled();
    fireEvent.click(line);
    await waitFor(() => expect(switchTo).toHaveBeenCalledOnce());
    expect(switchTo.mock.calls[0]?.[0]).toBe('w-meridian');
  });

  it('absent with no demo workspace', () => {
    showEmpty(null);
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.body.textContent).not.toContain('demo workspace');
  });
});

describe('the rail shows the first four jobs', () => {
  it('links the rest under "See all 6 jobs", so no job is out of reach', () => {
    show(Array.from({ length: 6 }, (_, i) => ({ ...QA, jobId: `j${i}`, title: `Job ${i}` })));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(href('See all 6 jobs')).toBe('/app/jobs');
    expect(screen.getAllByText('Competencies backed by evidence')).toHaveLength(4);
  });
});
