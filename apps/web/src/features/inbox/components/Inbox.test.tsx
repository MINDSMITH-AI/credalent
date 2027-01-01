// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { chooseOption, listedOptions } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { InboxData, InboxRow } from '../domain/inbox.ts';
import type { InboxBulkView } from '../domain/bulk.ts';
import { Inbox, type InboxView } from './Inbox.tsx';
import { AssessAll } from './InboxBulk.tsx';

// AIV-P1-021: the states and lines the e2e spec does not reach on its seed (loading, error, a line on CV text alone,
// a summary that could not be written, a job still awaiting its rubric). Synthetic cast only (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// base64url of {"kind":"inbox"}: the origin token, written out so the link's exact address is pinned.
const FROM_INBOX = 'eyJraW5kIjoiaW5ib3gifQ';
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const row = (personId: string, name: string, firstPass: InboxRow['firstPass']): InboxRow => ({
  personId,
  name,
  sources: ['linkedin', 'referral'],
  jobId: 'j-qa',
  jobTitle: 'QA Automation Engineer',
  jobs: 1,
  sameCv: false,
  applicationId: `a-${personId}`,
  applicationIds: [`a-${personId}`],
  firstPass,
  submittedAt: null,
  latest: new Date('2026-11-16T08:00:00.000Z'),
  needsLook: false,
  answered: false,
});
const done = (backed: number, restsOn: Extract<InboxRow['firstPass'], { status: 'done' }>['restsOn']) =>
  ({
    status: 'done',
    backed,
    of: 3,
    mustHaves: Array.from({ length: 3 }, (_, i) => ({
      name: i === 0 ? 'Test automation design' : null,
      status: i < backed ? ('backed' as const) : ('claim' as const),
    })),
    nextStep: backed >= 2 ? 'assess_fully' : 'request_evidence',
    restsOn,
  }) as const;

const rows = [
  row(
    'p-fatima',
    'Fatima Al Hammadi',
    done(3, {
      source: 'ai',
      text: '148 of 171 test cases in checkout-e2e are hers.',
      claim: false,
      citations: [{ itemId: 'i1', quote: '148 of 171 test cases', start: 0, end: 21 }],
    }),
  ),
  row(
    'p-sneha',
    'Sneha Iyer',
    done(2, {
      source: 'ai',
      text: 'Says she ran RAG in production.',
      claim: true,
      citations: [{ itemId: 'i-cv', quote: 'ran RAG in production', start: 0, end: 21 }],
    }),
  ),
  row('p-mark', 'Mark Reyes', done(1, null)),
  row('p-paolo', 'Paolo Garcia', done(0, { source: 'cv_only' })),
  row('p-youssef', 'Youssef Aziz', { status: 'awaiting_rubric' }),
];
const data: InboxData = {
  rows,
  worth: ['p-fatima', 'p-sneha'],
};
const ready = (overrides: Partial<Extract<InboxView, { status: 'ready' }>> = {}): InboxView => ({
  status: 'ready',
  data,
  view: 'everyone',
  source: null,
  sources: [],
  onSourceChange: vi.fn(),
  rows,
  total: rows.length,
  onViewChange: vi.fn(),
  page: 0,
  pages: 1,
  from: 0,
  onPageChange: vi.fn(),
  ...overrides,
});
// A person's row is the list item whose name heads it (the bulk preview's own list is outside the list region).
const rowOf = (name: string) =>
  within(
    screen.getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' }),
  )
    .getAllByRole('listitem')
    .find((li) => [...li.querySelectorAll('.font-bold')].some((el) => el.textContent === name)) as HTMLElement;

describe('Inbox', () => {
  it('AIV-P3-018: the Source filter lists the sources in the Inbox, only when there are two or more, and reports the choice', async () => {
    const onSourceChange = vi.fn();
    show(<Inbox view={ready({ sources: ['linkedin', 'careers_page'], onSourceChange })} />);
    expect(await listedOptions(userEvent, screen.getByLabelText('Source'))).toContain('All sources');
    await chooseOption(userEvent, screen.getByLabelText('Source'), 'linkedin');
    expect(onSourceChange).toHaveBeenCalledWith('linkedin');
    cleanup();
    show(<Inbox view={ready({ sources: ['linkedin'] })} />);
    expect(screen.queryByLabelText('Source')).toBeNull();
  });

  it('says it is loading', () => {
    show(<Inbox view={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading your inbox…');
  });

  it('Scenario: Loading and error: a failed read says so, and retries', async () => {
    const onRetry = vi.fn();
    show(<Inbox view={{ status: 'error', onRetry }} />);
    expect(screen.getByText('Nothing you saved is lost.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('Scenario: Empty inbox', () => {
    show(<Inbox view={ready({ data: { ...data, rows: [], worth: [] }, rows: [], total: 0 })} />);
    expect(screen.getByText('Nothing new.')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  // AIV-P1-333: a view with nobody in it is not offered.
  it('shows the views with people in them, with their counts', () => {
    show(<Inbox view={ready()} />);
    expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Worth your time today 2',
      'Needs evidence 2',
      'Everyone 5',
    ]);
  });

  it('draws no highlight without a source label, and never marks a claim', () => {
    show(<Inbox view={ready()} />);
    // The citation carries no source label, so the line is plain text rather than a highlight with an invented source.
    expect(within(rowOf('Fatima Al Hammadi')).getByText(/148 of 171 test cases/)).toBeTruthy();
    expect(rowOf('Fatima Al Hammadi').querySelector('mark')).toBeNull();
    // The link says it comes from the Inbox, as a fixed token, so the profile's breadcrumb leads back (AIV-P1-E23).
    expect(within(rowOf('Fatima Al Hammadi')).getByRole('link', { name: 'Assess fully' }).getAttribute('href')).toBe(
      `/app/candidates/p-fatima?job=j-qa&from=${FROM_INBOX}`,
    );
    // SAFETY: mutation check: removed the `if (restsOn.claim)` branch -> this test failed (the claim was marked)
    expect(rowOf('Sneha Iyer').querySelector('mark')).toBeNull();
    expect(within(rowOf('Sneha Iyer')).getByText('Claim, not yet shown in work')).toBeTruthy();
  });

  it('leaves a line plain when no cited quote appears in it', () => {
    const plain = { source: 'ai', text: 'Built the deploy pipeline.', claim: false } as const;
    const quoted = { itemId: 'i9', quote: 'kept builds under ten minutes', start: 0, end: 29 };
    show(
      <Inbox view={ready({ rows: [row('p-tarek', 'Tarek Mansour', done(3, { ...plain, citations: [quoted] }))] })} />,
    );
    expect(rowOf('Tarek Mansour').querySelector('mark')).toBeNull();
    expect(within(rowOf('Tarek Mansour')).getByText('Built the deploy pipeline.')).toBeTruthy();
  });

  // Scenario: A first pass is a first pass.
  it('draws the Mix with its counts, the must-haves in words and the first-pass-only note', () => {
    show(<Inbox view={ready()} />);
    const sneha = rowOf('Sneha Iyer');
    expect(within(sneha).getByRole('img', { name: '2 backed, 1 claim, 0 unknown' })).toBeTruthy();
    expect(within(sneha).getByText('Test automation design · backed')).toBeTruthy();
    expect(within(sneha).getByText('Must-have 3 · claim')).toBeTruthy();
    expect(within(sneha).getByText(/The must-haves only\. Assess fully collects evidence/)).toBeTruthy();
    // The legend shows once, under the first row's bar.
    expect(screen.getAllByText('Backed by evidence')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Show details for Sneha Iyer' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it("opens the Ask Credalent drawer with the strip's question, and says nothing changes until confirmed", async () => {
    const onAsk = vi.fn();
    show(<Inbox view={ready()} onAsk={onAsk} />);
    expect(screen.getByText('Nothing changes until you confirm.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Who should I assess first?' }));
    expect(onAsk).toHaveBeenCalledWith('Who should I assess first?');
  });

  it('says what a line rests on when there is no cited line', () => {
    show(<Inbox view={ready()} />);
    expect(within(rowOf('Paolo Garcia')).getByText('CV only. Every must-have rests on a claim.')).toBeTruthy();
    expect(within(rowOf('Paolo Garcia')).getByRole('link', { name: 'Request evidence' })).toBeTruthy();
    expect(within(rowOf('Mark Reyes')).getByText('Summary not available yet')).toBeTruthy();
    expect(within(rowOf('Youssef Aziz')).getByText('Waiting for scoring guide approval')).toBeTruthy();
    expect(within(rowOf('Youssef Aziz')).queryByRole('link')).toBeNull();
  });

  // AIV-P1-466 (QA D14): the row's "Request evidence" opens the request preview without leaving the Inbox.
  // SAFETY: mutation check: drew the step as the profile link again whatever `onRequest` -> this test failed
  it('Scenario: The Inbox row action opens the request preview', async () => {
    const onOpen = vi.fn();
    show(<Inbox view={ready()} request={{ onOpen, preview: <p>Preview here</p> }} />);
    await userEvent.click(
      within(rowOf('Paolo Garcia')).getByRole('button', { name: 'Request evidence from Paolo Garcia' }),
    );
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ personId: 'p-paolo' }));
    expect(screen.getByText('Preview here')).toBeTruthy();
    // Another step still links to the profile, where its action is.
    expect(within(rowOf('Paolo Garcia')).queryByRole('link', { name: 'Request evidence' })).toBeNull();
  });

  // AIV-P1-276. SAFETY: mutation check: ignored `answered` in NextStep -> this test failed (Request evidence shown)
  it('Scenario: The Inbox follows the answer: "Answered your request: review the answer", never "Request evidence"', () => {
    const cvOnly = { source: 'cv_only' } as const;
    const answered = { ...row('p-lukas', 'Lukas Schmidt', done(0, cvOnly)), answered: true };
    show(<Inbox view={ready({ rows: [answered] })} />);
    const link = within(rowOf('Lukas Schmidt')).getByRole('link', { name: 'Answered your request: review the answer' });
    expect(link.getAttribute('href')).toBe(`/app/candidates/p-lukas?job=j-qa&from=${FROM_INBOX}#answers`);
    expect(within(rowOf('Lukas Schmidt')).queryByRole('link', { name: 'Request evidence' })).toBeNull();
  });

  // AIV-P2-229: status never by colour alone (DESIGN.md): the chip is its icon and the word.
  it('Scenario Outline: An answered request shows its chip on the candidate\'s row: "Answered" with its icon', () => {
    const cvOnly = { source: 'cv_only' } as const;
    const sara = { ...row('p-sara', 'Sara Al Qahtani', done(0, cvOnly)), answered: true, request: 'answered' as const };
    show(<Inbox view={ready({ rows: [sara, row('p-paolo', 'Paolo Garcia', done(0, cvOnly))] })} />);
    const chip = within(rowOf('Sara Al Qahtani')).getByText('Answered');
    // The icon is decorative: the word carries the meaning.
    expect(chip.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(within(rowOf('Paolo Garcia')).queryByText('Answered')).toBeNull();
  });

  it('AIV-P1-692: a page of rows with its range, and a pager in place of Show more', async () => {
    const onPageChange = vi.fn();
    show(<Inbox view={ready({ rows: rows.slice(0, 2), pages: 3, onPageChange })} />);
    expect(screen.getByText('1–2 of 5')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('AIV-P1-692: select all ticks this page only, keeps the others and the bar says how many are elsewhere', async () => {
    const onSelectedIdsChange = vi.fn();
    const [first, second, third] = rows;
    if (!first || !second || !third) throw new Error('three rows are needed');
    show(
      <Inbox
        view={ready({ rows: [first, second], pages: 3 })}
        bulk={{
          selectedIds: [third.personId],
          onSelectedIdsChange,
          tooMany: () => false,
          onPreview: vi.fn(),
          preview: null,
          opened: 0,
          onConfirm: vi.fn(),
          onCancel: vi.fn(),
          done: null,
          clearSelection: vi.fn(),
        }}
      />,
    );
    expect(screen.getByText('1 selected · 1 not on this page')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all 2 shown' }));
    expect(onSelectedIdsChange).toHaveBeenCalledWith([third.personId, first.personId, second.personId]);
  });

  it('AIV-P1-022: flags several jobs and an earlier submission, each a chip with an icon and its words', () => {
    const tarek = {
      ...row('p-tarek', 'Tarek Mansour', done(3, null)),
      jobs: 2,
      applicationIds: ['a-1', 'a-2'],
    };
    const anna = {
      ...row('p-anna', 'Anna Schmidt', { ...done(2, null), nextStep: 'check_before_acting' as const }),
      submittedAt: new Date('2026-11-03T08:00:00.000Z'),
    };
    show(<Inbox view={ready({ rows: [tarek, anna] })} />);
    expect(within(rowOf('Tarek Mansour')).getByText(/2 jobs · best fit shown/)).toBeTruthy();
    const several = within(rowOf('Tarek Mansour')).getByText('Applied to 2 jobs');
    expect(several.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const submitted = within(rowOf('Anna Schmidt')).getByText('Already submitted, Tue 3 Nov');
    expect(submitted.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(within(rowOf('Anna Schmidt')).getByRole('link', { name: 'Check before acting' })).toBeTruthy();
    expect(within(rowOf('Anna Schmidt')).queryByText(/Applied to/)).toBeNull();
  });

  it('AIV-P2-140: a person a new application brought back reads "Was archived on", with an icon', () => {
    const hala = { ...row('p-hala', 'Hala Saleh', done(2, null)), wasArchivedAt: new Date('2026-12-03T09:00:00.000Z') };
    show(<Inbox view={ready({ rows: [hala] })} />);
    const flag = within(rowOf('Hala Saleh')).getByText('Was archived on 3 December 2026');
    expect(flag.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

const youssef = (jobs: number, restsOn: Parameters<typeof done>[1] = { source: 'cv_only' }) => ({
  ...row('p-youssef', 'Youssef Aziz', done(0, restsOn)),
  jobTitle: 'Staff Backend Engineer',
  jobs,
  applicationIds: Array.from({ length: jobs }, (_, i) => `a-youssef-${i}`),
  sameCv: true,
});

describe('AIV-P1-022: the same CV sent to several jobs', () => {
  it('Scenario: Same CV to five roles: "5 jobs · best fit shown" and the same-CV line', () => {
    show(<Inbox view={ready({ rows: [youssef(5)] })} />);
    expect(within(rowOf('Youssef Aziz')).getByText(/5 jobs · best fit shown/)).toBeTruthy();
    expect(
      within(rowOf('Youssef Aziz')).getByText('The same CV sent to all five jobs. Nothing to inspect yet.'),
    ).toBeTruthy();
  });

  it.each([
    [2, 'The same CV sent to both jobs. Nothing to inspect yet.'],
    [3, 'The same CV sent to all three jobs. Nothing to inspect yet.'],
    [7, 'The same CV sent to all 7 jobs. Nothing to inspect yet.'],
  ])('reads naturally for %i jobs', (jobs, line) => {
    show(<Inbox view={ready({ rows: [youssef(jobs)] })} />);
    expect(within(rowOf('Youssef Aziz')).getByText(line)).toBeTruthy();
  });

  // AIV-P1-527: "In N jobs" counts live applications everywhere, but "the same CV" speaks only of the new ones compared.
  // SAFETY: mutation check: read the same-CV count from `row.jobs` -> this test failed ("all four jobs")
  it('says the same CV went to the new applications compared, not to every live application', () => {
    show(<Inbox view={ready({ rows: [{ ...youssef(2), jobs: 4 }] })} />);
    const youssefRow = rowOf('Youssef Aziz');
    expect(within(youssefRow).getByText('The same CV sent to both jobs. Nothing to inspect yet.')).toBeTruthy();
    expect(within(youssefRow).getByText(/2 jobs · best fit shown/)).toBeTruthy();
    expect(within(youssefRow).getByText('Applied to 4 jobs')).toBeTruthy();
  });

  // "Nothing to inspect yet" would be untrue beside a cited line.
  it('keeps a line with evidence as it is', () => {
    const text = 'Maintains an open-source saga library.';
    show(<Inbox view={ready({ rows: [youssef(5, { source: 'ai', text, claim: false, citations: [] })] })} />);
    expect(within(rowOf('Youssef Aziz')).getByText(text)).toBeTruthy();
    expect(within(rowOf('Youssef Aziz')).queryByText(/The same CV/)).toBeNull();
  });
});

// AIV-P1-023: the bulk bar, its preview and what a confirmed move reports.
const bulk = (overrides: Partial<InboxBulkView> = {}): InboxBulkView => ({
  selectedIds: [],
  onSelectedIdsChange: vi.fn(),
  tooMany: () => false,
  onPreview: vi.fn(),
  preview: null,
  opened: 0,
  onConfirm: vi.fn(async () => undefined),
  onCancel: vi.fn(),
  done: null,
  clearSelection: vi.fn(),
  ...overrides,
});

const PREVIEW =
  'Assess 2 people fully for their best-fit job. Their repositories and links are read and their evidence is scored. Nothing is sent to them.';

describe('Inbox bulk actions', () => {
  it('Scenario: Bulk actions need a selection: the bar is hidden until someone is selected', () => {
    show(<Inbox view={ready()} bulk={bulk()} />);
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Select Fatima Al Hammadi' })).toBeTruthy();
  });

  // Scenario: Bulk assess is previewed and confirmed. SAFETY: mutation check: made the button call onConfirm -> this test failed
  it('Scenario: "Assess all 2" only opens the preview of everyone shown; nothing moves', async () => {
    const onPreview = vi.fn();
    const onConfirm = vi.fn(async () => undefined);
    show(<AssessAll rows={rows.slice(0, 2)} bulk={bulk({ onPreview, onConfirm })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Assess all 2' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima', 'p-sneha']);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // AIV-P1-776. SAFETY: mutation check: removed the unreadable filter in AssessAll -> this test failed ("Assess all 2")
  it('leaves a CV that could not be read out of "Assess all", and offers to ask for another', async () => {
    const onPreview = vi.fn();
    const bad = {
      ...row('p-bad', 'Karim Nasser', { status: 'pending' }),
      cv: { status: 'needs_look', unreadable: true },
    } as const;
    const { unmount } = show(<AssessAll rows={[rows[0] as InboxRow, bad]} bulk={bulk({ onPreview })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Assess all 1' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima']);
    unmount();
    const { container } = show(<Inbox view={ready({ rows: [bad], total: 1 })} bulk={bulk()} />);
    const shown = within(rowOf('Karim Nasser'));
    expect(shown.getByText('CV could not be read')).toBeTruthy();
    expect(shown.queryByRole('button', { name: 'Assess fully: Karim Nasser' })).toBeNull();
    const ask = shown.getByRole('link', { name: 'Ask for another CV from Karim Nasser' });
    expect(ask.getAttribute('href')).toContain('/app/jobs/j-qa/message');
    ask.focus();
    expect(document.activeElement).toBe(ask);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('AIV-P1-776: a CV that was read but failed "needs a look" and stays in "Assess all"', async () => {
    const onPreview = vi.fn();
    const failed = {
      ...row('p-failed', 'Omar Alsuwaidi', { status: 'pending' }),
      cv: { status: 'needs_look' },
    } as const;
    const { unmount } = show(<AssessAll rows={[rows[0] as InboxRow, failed]} bulk={bulk({ onPreview })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Assess all 2' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima', 'p-failed']);
    unmount();
    show(<Inbox view={ready({ rows: [failed], total: 1 })} bulk={bulk()} />);
    expect(within(rowOf('Omar Alsuwaidi')).getByText('CV needs a look')).toBeTruthy();
  });

  it('Scenario: Never a rejection action: the bar offers Assess fully and Save for later only', async () => {
    const onPreview = vi.fn();
    show(<Inbox view={ready()} bulk={bulk({ selectedIds: ['p-fatima', 'p-mark'], onPreview })} />);
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    expect(
      within(bar)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Assess fully', 'Save for later']);
    expect(within(bar).queryByRole('button', { name: /reject|decline/i })).toBeNull();
    await userEvent.click(within(bar).getByRole('button', { name: 'Assess fully' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima', 'p-mark']);
  });

  it('Scenario: Assess fully after a preview: says nothing is sent, lists everyone, and Cancel only closes it', async () => {
    const onCancel = vi.fn();
    const people = [
      { id: 'p-fatima', name: 'Fatima Al Hammadi', jobTitle: 'QA Automation Engineer' },
      { id: 'p-tarek', name: 'Tarek Mansour', jobTitle: 'Staff Backend Engineer' },
    ];
    show(
      <Inbox
        view={ready()}
        bulk={bulk({ selectedIds: ['p-fatima'], preview: { to: 'assessing', people }, onCancel })}
      />,
    );
    expect(
      screen.getByRole('heading', {
        name: PREVIEW,
      }),
    ).toBeTruthy();
    // Each person's job is listed with their name.
    expect(screen.getByText('Tarek Mansour').closest('li')?.textContent).toBe('Tarek MansourStaff Backend Engineer');
    // SAFETY: mutation check: removed the preview's `consequence` -> this assertion failed
    const region = screen.getByRole('dialog', {
      name: PREVIEW,
    });
    expect(within(region).getByText('Nothing changes until you confirm.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('Scenario: Save for later: the preview says they are not contacted', () => {
    const people = [{ id: 'p-mark', name: 'Mark Reyes', jobTitle: 'QA Automation Engineer' }];
    show(<Inbox view={ready()} bulk={bulk({ preview: { to: 'in_pool', people } })} />);
    expect(
      screen.getByRole('heading', {
        name: '1 person leaves the Inbox and is saved for later with their evidence. They are not contacted.',
      }),
    ).toBeTruthy();
  });

  it('Scenario: Partial failure is reported: "1 of 2 done", naming who withdrew', () => {
    const outcome = {
      to: 'assessing' as const,
      done: 1,
      total: 2,
      skipped: [{ name: 'Paolo Garcia', reason: 'withdrawn' as const }],
      jobs: [{ id: 'job-1', title: 'Platform Engineer' }],
    };
    show(<Inbox view={ready()} bulk={bulk({ done: outcome })} />);
    // AIV-P1-782: and where the person who moved now is.
    expect(screen.getByRole('link', { name: 'See them in Platform Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/job-1/candidates',
    );
    expect(screen.getByText(/^1 of 2 done\. Paolo Garcia withdrew the application\./)).toBeTruthy();
  });
});

// AIV-P2-161: a row not assessed yet opens the same preview, for that person alone.
describe('Inbox "Assess fully" on a row', () => {
  it('only opens the preview: nothing moves', async () => {
    const onPreview = vi.fn();
    const onConfirm = vi.fn(async () => undefined);
    const [fatima] = rows as [InboxRow];
    const unassessed = { ...fatima, firstPass: { status: 'pending' as const } };
    show(<Inbox view={ready({ rows: [unassessed] })} bulk={bulk({ onPreview, onConfirm })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Assess fully: Fatima Al Hammadi' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima']);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /first pass/i })).toBeNull();
  });

  it('a first pass that suggests it has the same button, not a link to the profile', async () => {
    const onPreview = vi.fn();
    const [fatima] = rows as [InboxRow];
    show(<Inbox view={ready({ rows: [fatima] })} bulk={bulk({ onPreview })} />);
    expect(screen.queryByRole('link', { name: 'Assess fully' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Assess fully: Fatima Al Hammadi' }));
    expect(onPreview).toHaveBeenCalledWith('assessing', ['p-fatima']);
  });
});

describe('Scenario: "Add CVs from this chat" on the Inbox (AIV-P1-530)', () => {
  it('is a button that opens Add CVs, never a question to the assistant; offered only when there is a job', async () => {
    const onAsk = vi.fn();
    const onAddCvs = vi.fn();
    show(<Inbox view={ready()} onAsk={onAsk} onAddCvs={onAddCvs} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add CVs from this chat' }));
    expect(onAddCvs).toHaveBeenCalledOnce();
    expect(onAsk).not.toHaveBeenCalled();
    cleanup();
    show(<Inbox view={ready()} onAsk={onAsk} />);
    expect(screen.queryByText('Add CVs from this chat')).toBeNull();
  });
});

const unassessed = (personId: string, name: string, cv?: InboxRow['cv']) => ({
  ...row(personId, name, { status: 'pending' }),
  ...(cv && { cv }),
});
const mentions = (...found: ('mentioned' | 'cannot_tell')[]): InboxRow['cv'] => ({
  status: 'mentions',
  mustHaves: found.map((mention, i) => ({ name: ['Playwright', 'Kubernetes'][i] ?? 'Communication', mention })),
});

const retryView = (over: Partial<CvRetryView> = {}): CvRetryView => ({
  pending: false,
  problemFor: () => null,
  queuedFor: () => false,
  onRetry: vi.fn(),
  ...over,
});
// AIV-P2-159: a row with no first pass says what its CV mentions.
describe('Inbox CV mentions', () => {
  const list = [
    unassessed('p-fatima', 'Fatima Al Hammadi', mentions('mentioned', 'cannot_tell', 'cannot_tell')),
    unassessed('p-mark', 'Mark Reyes', { status: 'reading' }),
    unassessed('p-anna', 'Anna Schmidt', { status: 'needs_look' }),
    unassessed('p-youssef', 'Youssef Aziz', mentions('cannot_tell')),
  ];

  it('says what each CV mentions, by name in the details, with no score and no next step', async () => {
    show(<Inbox view={ready({ data: { rows: list, worth: [] }, rows: list, total: list.length })} />);
    const fatima = within(rowOf('Fatima Al Hammadi'));
    expect(fatima.getByText('At least 1 of 3 must-haves mentioned in CV')).toBeTruthy();
    expect(fatima.queryByRole('img')).toBeNull();
    expect(fatima.queryByRole('link')).toBeNull();
    await userEvent.click(fatima.getByRole('button', { name: 'Show details for Fatima Al Hammadi' }));
    expect(fatima.getByText('Playwright · Mentioned in CV')).toBeTruthy();
    expect(fatima.getByText('Kubernetes · Cannot tell from the CV')).toBeTruthy();
    expect(fatima.getByText('Communication · Cannot tell from the CV')).toBeTruthy();
    expect(rowOf('Fatima Al Hammadi').textContent).not.toMatch(/backed|of 100/);
  });

  const failed = (name: string | null) => [
    { ...unassessed('p-anna', 'Anna Schmidt', { status: 'needs_look', retrySourceId: 'src-1' }), name },
  ];

  it('offers "Try again" on a CV that failed to read, for that CV only, disabled while it runs', async () => {
    const retry = retryView();
    show(
      <Inbox
        view={ready({ data: { rows: failed('Anna Schmidt'), worth: [] }, rows: failed('Anna Schmidt'), total: 1 })}
        retry={retry}
      />,
    );
    await userEvent.click(
      within(rowOf('Anna Schmidt')).getByRole('button', { name: 'Try again to read the CV of Anna Schmidt' }),
    );
    expect(retry.onRetry).toHaveBeenCalledWith({
      kind: 'cv',
      sourceId: 'src-1',
      jobId: failed('Anna Schmidt')[0]?.jobId,
    });
    expect(within(rowOf('Anna Schmidt')).getByText('Score: not yet available')).toBeTruthy();
  });

  // AIV-P1-705: a CV with no result for too long is named, and can be asked for again.
  it('says a stuck CV is not read yet, with "Try again" and no number, titled by what its file says of the job', async () => {
    const retry = retryView();
    const stuck = [
      unassessed('p-new', 'Unnamed applicant', { status: 'not_read', retrySourceId: 'src-9', title: 'QA Engineer CV' }),
      unassessed('p-other', 'Unnamed applicant', { status: 'reading' }),
    ];
    const { container } = show(
      <Inbox view={ready({ data: { rows: stuck, worth: [] }, rows: stuck, total: 2 })} retry={retry} />,
    );
    const stuckRow = within(rowOf('Unnamed applicant, QA Engineer CV'));
    expect(stuckRow.getByText('CV not read yet')).toBeTruthy();
    expect(stuckRow.getByText('Score: not yet available')).toBeTruthy();
    expect(stuckRow.queryByRole('img')).toBeNull();
    await userEvent.click(
      stuckRow.getByRole('button', { name: 'Try again to read the CV of Unnamed applicant, QA Engineer CV' }),
    );
    expect(retry.onRetry).toHaveBeenCalledWith({ kind: 'cv', sourceId: 'src-9', jobId: stuck[0]?.jobId });
    const reading = within(rowOf('Unnamed applicant'));
    expect(reading.getByText('Reading CV…')).toBeTruthy();
    expect(reading.queryByRole('button', { name: /Try again/ })).toBeNull();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('disables "Try again" while a retry runs and says when it did not work', () => {
    const retry = retryView({ pending: true, problemFor: () => 'failed' });
    show(
      <Inbox
        view={ready({ data: { rows: failed('Anna Schmidt'), worth: [] }, rows: failed('Anna Schmidt'), total: 1 })}
        retry={retry}
      />,
    );
    const anna = within(rowOf('Anna Schmidt'));
    expect(anna.getByRole('button', { name: /Try again/ }).hasAttribute('disabled')).toBe(true);
    expect(anna.getByText('That did not work. Try again in a moment.')).toBeTruthy();
  });

  it('names an unnamed row in the button label and draws no button for a role that may not retry', () => {
    const view = ready({ data: { rows: failed(null), worth: [] }, rows: failed(null), total: 1 });
    const { unmount } = show(<Inbox view={view} retry={retryView()} />);
    expect(screen.getByRole('button', { name: 'Try again to read the CV of Unnamed applicant' })).toBeTruthy();
    unmount();
    show(<Inbox view={view} />);
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  });

  it('says a CV is still being read or needs a look, marking no must-have, and cannot tell with no term', () => {
    show(<Inbox view={ready({ data: { rows: list, worth: [] }, rows: list, total: list.length })} />);
    expect(within(rowOf('Mark Reyes')).getByText('Reading CV…')).toBeTruthy();
    expect(within(rowOf('Mark Reyes')).getByText('Score: not yet available')).toBeTruthy();
    expect(within(rowOf('Mark Reyes')).queryByRole('button', { name: /Try again/ })).toBeNull();
    expect(within(rowOf('Anna Schmidt')).getByText('CV needs a look')).toBeTruthy();
    for (const name of ['Mark Reyes', 'Anna Schmidt']) expect(rowOf(name).textContent).not.toContain('mentioned in CV');
    expect(within(rowOf('Youssef Aziz')).getByText('Cannot tell from the CV')).toBeTruthy();
  });
});

// QA 1 Jan 2027, R20: a skill the CV mentions was drawn as a warning, one it was said to lack as plain information.
it('a mentioned must-have is no warning', async () => {
  const list = [unassessed('p-fatima', 'Fatima Al Hammadi', mentions('mentioned', 'cannot_tell'))];
  show(<Inbox view={ready({ data: { rows: list, worth: [] }, rows: list, total: 1 })} />);
  const fatima = within(rowOf('Fatima Al Hammadi'));
  await userEvent.click(fatima.getByRole('button', { name: 'Show details for Fatima Al Hammadi' }));
  expect(fatima.getByText('Playwright · Mentioned in CV').closest('[class*="warn"]')).toBeNull();
});
