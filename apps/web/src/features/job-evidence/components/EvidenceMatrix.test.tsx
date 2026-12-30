// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EvidenceCard } from '@/features/evidence-profile/domain/evidenceCards.ts';
import {
  byBiggestGap,
  evidenceStats,
  type EvidenceMatrixView,
  type EvidenceRow,
  type RowEvidence,
  type ScoredRow,
} from '../domain/jobEvidence.ts';
import { EvidenceMatrix } from './EvidenceMatrix.tsx';

// The Evidence step as master-detail (AIV-P1-553): list, panel, chips, keyboard. The states the e2e spec does not
// reach. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
let original: typeof window.matchMedia;
afterAll(() => {
  window.matchMedia = original;
});
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
  // jsdom has no matchMedia: a narrow screen (below tablet width), where the list and the detail take turns.
  original = window.matchMedia;
  window.matchMedia = ((query: string) => ({ matches: false, media: query })) as typeof window.matchMedia;
});

const JOB = '0190d4a2-0000-7000-9000-000000001051';
const columns = [
  { competencyId: 'llm', name: 'LLM systems in production', needed: 4, weightPercent: 60 },
  { competencyId: 'arabic', name: 'Arabic and bilingual NLP', needed: 2, weightPercent: 40 },
];
const backed = { nothingBacked: false, needsMet: false };
const raw: EvidenceRow[] = [
  {
    personId: 'sara',
    name: 'Sara Al Qahtani',
    cells: { llm: 'strong', arabic: 'claim' },
    ...backed,
    request: { status: 'sent', sentAt: '2026-11-18T06:00:00.000Z', state: 'sentByEmail' },
  },
  {
    personId: 'omar',
    name: 'Omar Al Suwaidi',
    cells: { llm: 'supporting', arabic: null },
    ...backed,
    request: { status: 'quiet', sentAt: '2026-11-10T06:00:00.000Z', state: 'quiet' },
  },
  {
    personId: 'arjun',
    name: 'Arjun Menon',
    cells: { llm: 'claim', arabic: 'claim' },
    ...backed,
    needsMet: true,
    request: { status: 'none' },
  },
  {
    personId: 'priya',
    name: 'Priya Nair',
    cells: { llm: 'medium' },
    ...backed,
    request: { status: 'draft', sentAt: null, state: 'draft' },
  },
];
const scored = byBiggestGap(columns, raw);
const view = (over: Partial<EvidenceMatrixView> = {}): EvidenceMatrixView => ({
  status: 'ready',
  jobId: JOB,
  jobTitle: 'Senior AI Engineer',
  columns,
  rows: scored,
  total: scored.length,
  requests: true,
  gaps: 'ask',
  read: { count: 4, total: 5, unread: 1, all: 'no' },
  stats: evidenceStats(scored),
  filter: 'all',
  counts: { all: 4, notAsked: 2, waiting: 2, undelivered: 0, replied: 0 },
  onFilter: () => {},
  query: '',
  onQuery: () => {},
  sort: 'gap',
  onSort: () => {},
  page: 0,
  pages: 1,
  onPage: () => {},
  selectedRows: [],
  onToggleRow: () => {},
  scope: 2,
  onToggleScope: () => {},
  onClearSelection: () => {},
  active: scored[0] ?? null,
  onActive: () => {},
  onOpen: () => {},
  detailOpen: false,
  onBack: () => {},
  evidence: undefined,
  onRetryRow: () => {},
  topReady: false,
  unbacked: 0,
  ...over,
});
const byId = (id: string) => scored.find((r) => r.personId === id) as ScoredRow;
const show = (
  v: Parameters<typeof EvidenceMatrix>[0]['view'],
  props: Partial<Parameters<typeof EvidenceMatrix>[0]> = {},
) =>
  render(
    <IntlProvider {...intl}>
      <EvidenceMatrix view={v} {...props} />
    </IntlProvider>,
  );
const primaryActions = () =>
  within(screen.getByRole('article'))
    .getAllByRole('button')
    .filter((b) => b.className.includes('bg-action'));
const chips = () => within(screen.getByRole('group', { name: 'Show candidates by request status' }));
const list = () => screen.getByRole('list', { name: 'Evidence by candidate, biggest gap first' });

describe('EvidenceMatrix', () => {
  it('sums up in one line, with its basis once, and shows the footer averages', () => {
    show(view());
    expect(screen.getByText(/4 of 5 CVs assessed/)).toBeTruthy();
    expect(screen.getByText(/2 not asked · 1 unsent draft · 2 sent/)).toBeTruthy();
    expect(screen.getAllByText('Observed')).toHaveLength(2);
    expect(screen.getByText(/Average across 4 candidates/)).toBeTruthy();
  });

  it('says "Not yet available", never a 0, for the averages with nobody assessed', () => {
    show(
      view({
        rows: [],
        total: 0,
        active: null,
        stats: evidenceStats([]),
        counts: { all: 0, notAsked: 0, waiting: 0, undelivered: 0, replied: 0 },
      }),
    );
    expect(screen.getAllByText(/Not yet available/).length).toBeGreaterThan(0);
    expect(screen.getByText('No one is assessed yet.')).toBeTruthy();
  });

  it('filters by the tabs, one per request state; "All" shows everyone', async () => {
    const onFilter = vi.fn();
    const { rerender } = show(view({ onFilter }));
    await userEvent.click(chips().getByRole('radio', { name: /Not asked yet/ }));
    expect(onFilter).toHaveBeenLastCalledWith('notAsked');
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ onFilter, filter: 'waiting' })} />
      </IntlProvider>,
    );
    expect((chips().getByRole('radio', { name: /Waiting for reply/ }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(chips().getByRole('radio', { name: /^All/ }));
    expect(onFilter).toHaveBeenLastCalledWith('all');
  });

  it('marks bounced requests with the warning icon and the word, on its chip and its row', () => {
    const bounced = byBiggestGap(columns, [
      { ...(raw[0] as EvidenceRow), request: { status: 'sent', sentAt: null, state: 'notDelivered' } },
    ]);
    show(
      view({
        rows: bounced,
        active: bounced[0] ?? null,
        counts: { all: 1, notAsked: 0, waiting: 0, undelivered: 1, replied: 0 },
      }),
    );
    expect(screen.getAllByText('Not delivered').length).toBeGreaterThanOrEqual(2);
  });

  it('lists each candidate with initials, coverage and a request status, in the order given', () => {
    show(view());
    const rows = within(list()).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    const of = (name: string) => within(rows.find((r) => r.textContent?.includes(name)) as HTMLElement);
    expect(of('Sara Al Qahtani').getByText('SQ')).toBeTruthy();
    expect(of('Sara Al Qahtani').getByText('60% backed · 40% CV only')).toBeTruthy();
    // AIV-P2-163: each row carries the one request status chip, its precise state, not the filter group's word.
    expect(of('Sara Al Qahtani').getByText('Sent by email')).toBeTruthy();
    expect(of('Priya Nair').getByText('Draft')).toBeTruthy();
    expect(of('Arjun Menon').getByText('Not asked yet')).toBeTruthy();
    expect(
      within(list())
        .getAllByRole('button')
        .map((b) => b.querySelector('b')?.textContent),
    ).toEqual(scored.map((r) => r.name));
  });

  // SAFETY: mutation check: `selectable` without the requestGroup check -> this test failed (checkboxes on sent rows)
  it('Scenario: only candidates not yet asked carry a checkbox, so nobody is asked twice', async () => {
    const onToggleRow = vi.fn();
    show(view({ onToggleRow }));
    expect(
      within(list())
        .getAllByRole('checkbox')
        .map((c) => c.getAttribute('aria-label') ?? c.closest('label')?.textContent),
    ).toEqual(['Select Arjun Menon', 'Select Priya Nair']);
    await userEvent.click(within(list()).getByRole('checkbox', { name: 'Select Arjun Menon' }));
    expect(onToggleRow).toHaveBeenCalledWith('arjun');
  });

  it('moves the chosen candidate with the arrow keys and ticks with Space, only where ticking is allowed', async () => {
    const onActive = vi.fn();
    const onToggleRow = vi.fn();
    show(view({ onActive, onToggleRow }));
    const sara = within(list()).getAllByRole('button')[0] as HTMLElement;
    sara.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(onActive).toHaveBeenCalledWith(scored[1]?.personId);
    expect(document.activeElement).toBe(within(list()).getAllByRole('button')[1]);
    await userEvent.keyboard(' ');
    expect(onToggleRow).not.toHaveBeenCalled();
    const arjunButton = within(list()).getByRole('button', { name: /Arjun Menon/ });
    arjunButton.focus();
    await userEvent.keyboard(' ');
    expect(onToggleRow).toHaveBeenCalledWith('arjun');
  });

  it('chooses the candidate whose row is pressed and marks it as current', async () => {
    const onOpen = vi.fn();
    show(view({ onOpen }));
    expect(
      within(list())
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-current') === 'true'),
    ).toHaveLength(1);
    await userEvent.click(within(list()).getByRole('button', { name: /Omar Al Suwaidi/ }));
    expect(onOpen).toHaveBeenCalledWith('omar');
  });

  it('the panel shows the split with its percentages in words, the one action, and skills to follow up first', () => {
    show(view({ active: byId('arjun') }), { onRequestRow: () => {} });
    const panel = screen.getByRole('article', { name: 'Arjun Menon' });
    expect(within(panel).getByRole('link', { name: 'Open the full profile' }).getAttribute('href')).toMatch(
      /^\/app\/candidates\/arjun\?job=/,
    );
    expect(within(panel).getByText('100% CV coverage', { exact: false })).toBeTruthy();
    expect(within(panel).getByText('0% backed')).toBeTruthy();
    expect(within(panel).getByText('100% CV only')).toBeTruthy();
    expect(within(panel).getByText('0% unmentioned')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Request evidence from Arjun Menon' })).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: /Follow up · 2/ })).toBeTruthy();
    expect(within(panel).queryByRole('heading', { name: /Backed by work/ })).toBeNull();
    expect(within(panel).getByText('Ask about LLM systems in production')).toBeTruthy();
  });

  it.each([
    ['arjun', 'Request evidence from Arjun Menon', 'button'],
    ['priya', 'View draft for Priya Nair', 'button'],
    ['sara', 'View status of Sara Al Qahtani’s request', 'link'],
    ['bounced', 'Check email: Hala Saleh’s request may not have arrived, send it again from My desk', 'link'],
    ['replied', 'Review reply from Noor Haddad', 'link'],
  ] as const)('Scenario Outline: %s gets one action, %s', (id, name, role) => {
    const extra = byBiggestGap(columns, [
      {
        personId: 'bounced',
        name: 'Hala Saleh',
        cells: { llm: 'claim' },
        ...backed,
        request: { status: 'sent', sentAt: null, state: 'notDelivered' },
      },
      {
        personId: 'replied',
        name: 'Noor Haddad',
        cells: { llm: 'claim' },
        ...backed,
        request: { status: 'answered', sentAt: null, state: 'answered' },
      },
    ]);
    const active = [...scored, ...extra].find((r) => r.personId === id) as ScoredRow;
    show(view({ active }), { onRequestRow: () => {} });
    const panel = screen.getByRole('article');
    const actions = within(panel).queryAllByRole(role, {
      name: /Request evidence from|View draft|View status|Check email|Review reply/,
    });
    expect(actions).toHaveLength(1);
    expect(within(panel).getByRole(role, { name })).toBeTruthy();
  });

  it('keeps one primary button: the panel action steps back while rows are ticked or the next-step card shows', () => {
    const { rerender } = show(view({ active: byId('arjun') }), { onRequestRow: () => {} });
    expect(primaryActions()).toHaveLength(1);
    for (const over of [{ selectedRows: [byId('arjun')] }, { unbacked: 2 }, { topReady: true }]) {
      rerender(
        <IntlProvider {...intl}>
          <EvidenceMatrix view={view({ active: byId('arjun'), ...over })} onRequestRow={() => {}} />
        </IntlProvider>,
      );
      expect(primaryActions()).toHaveLength(0);
    }
  });

  it('opens the request preview for the panel’s action; nothing is sent from here', async () => {
    const onRequestRow = vi.fn();
    show(view({ active: byId('arjun') }), { onRequestRow });
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from Arjun Menon' }));
    expect(onRequestRow).toHaveBeenCalledWith(expect.objectContaining({ personId: 'arjun' }));
  });

  it('opens a skill: what backs it, CV claims counted zero, what to ask next, and its sources', async () => {
    const cards: EvidenceCard[] = [
      {
        competencyId: 'llm',
        name: 'LLM systems in production',
        weightPercent: 60,
        lead: { strength: 'strong', provenance: 'submitted' },
        items: [
          { id: 'i1', excerpt: 'Shipped an evaluation harness', source: 'Repository', highlighted: true, own: null },
        ],
        sources: [{ key: 's1', kind: 'link', text: 'llm-eval-harness', url: 'https://code.credalent.example/eval' }],
        claimOnly: false,
        limits: [],
        claims: false,
      },
      {
        competencyId: 'arabic',
        name: 'Arabic and bilingual NLP',
        weightPercent: 40,
        lead: { strength: 'supporting', provenance: 'claim' },
        items: [
          {
            id: 'i2',
            excerpt: 'Bilingual search',
            source: 'CV, page 1',
            highlighted: false,
            own: { strength: 'supporting', provenance: 'claim' },
          },
        ],
        sources: [],
        claimOnly: true,
        limits: [],
        claims: true,
      },
    ];
    const ready: RowEvidence = { status: 'ready', cards };
    show(view({ active: byId('sara'), evidence: ready }));
    const backedSkill = screen.getByRole('button', { name: /LLM systems in production/ });
    expect(backedSkill.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(backedSkill);
    expect(screen.getByText('Shipped an evaluation harness')).toBeTruthy();
    expect(screen.getByRole('link', { name: /llm-eval-harness/ }).getAttribute('href')).toBe(
      'https://code.credalent.example/eval',
    );
    await userEvent.click(screen.getByRole('button', { name: /Arabic and bilingual NLP/ }));
    expect(screen.getByText('CV claims, counted zero')).toBeTruthy();
    expect(
      screen.getByText('Ask next: work that shows Arabic and bilingual NLP.', { selector: 'p.text-text' }),
    ).toBeTruthy();
  });

  // SAFETY: mutation check: grouped by `i.own?.provenance` alone -> this test failed (the CV line read as inspected work)
  it('a claim-only skill lists its CV line under the claims, never under inspected work', async () => {
    const cards: EvidenceCard[] = [
      {
        competencyId: 'arabic',
        name: 'Arabic and bilingual NLP',
        weightPercent: 40,
        lead: { strength: 'supporting', provenance: 'claim' },
        // A line like the lead has no `own`.
        items: [{ id: 'i2', excerpt: 'Bilingual search', source: 'CV, page 1', highlighted: false, own: null }],
        sources: [],
        claimOnly: true,
        limits: [],
        claims: true,
      },
    ];
    show(view({ active: byId('sara'), evidence: { status: 'ready', cards } }));
    await userEvent.click(screen.getByRole('button', { name: /Arabic and bilingual NLP/ }));
    expect(screen.getByText('CV claims, counted zero')).toBeTruthy();
    expect(screen.queryByText(/Inspected work/)).toBeNull();
    expect(screen.getAllByText('Bilingual search')).toHaveLength(1);
  });

  it('an opened skill loads, says nothing is on file, and offers a retry when the read failed', async () => {
    const onRetryRow = vi.fn();
    const { rerender } = show(view({ active: byId('omar'), evidence: { status: 'loading' } }));
    await userEvent.click(screen.getByRole('button', { name: /Arabic and bilingual NLP/ }));
    expect(screen.getByText('Loading the evidence by skill…')).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ active: byId('omar'), evidence: { status: 'failed' }, onRetryRow })} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryRow).toHaveBeenCalledWith('omar');
  });

  // Not a safety test: the server sends no request data and refuses the request; this only checks the screen shows none.
  it('leaves the chips, checkboxes, request status and request action out for a member who may not read requests', () => {
    const noRequests = byBiggestGap(
      columns,
      raw.map(({ request: _request, ...rest }) => rest),
    );
    show(view({ requests: false, rows: noRequests, active: noRequests[0] ?? null }), { onRequestRow: undefined });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Not asked yet/ })).toBeNull();
    expect(screen.queryByText(/Request evidence/)).toBeNull();
    expect(screen.queryByText(/not asked/)).toBeNull();
    expect(screen.getByRole('article')).toBeTruthy();
  });

  it('shows "Request evidence (n)" only while rows are ticked, and opens the preview it is given', async () => {
    const onPreview = vi.fn();
    const { rerender } = show(view(), { request: { count: 0, onPreview, preview: null } });
    expect(screen.queryByRole('button', { name: /^Request evidence \(/ })).toBeNull();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view()} request={{ count: 2, onPreview, preview: <p>Preview of 2</p> }} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence (2)' }));
    expect(onPreview).toHaveBeenCalled();
    expect(screen.getByText('Preview of 2')).toBeTruthy();
  });

  it('the warning chip names the unreadable CVs and source checks, and opens the authorship panel', async () => {
    const onToggle = vi.fn();
    show(view(), { authorship: { sourceChecks: 3, open: false, onToggle } });
    const chip = screen.getByRole('button', { name: '1 unreadable CV · 3 source checks' });
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(chip);
    expect(onToggle).toHaveBeenCalled();
  });

  it('says which rows the page holds and which page it is, with Previous and Next', async () => {
    const onPage = vi.fn();
    show(view({ total: 22, pages: 4, onPage }));
    expect(screen.getByText('1–4 of 22')).toBeTruthy();
    expect(screen.getByText('Page 1 of 4')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(1);
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('searches and sorts through the callbacks it is given, and says so when nobody matches', async () => {
    const onQuery = vi.fn();
    const { rerender } = show(view({ onQuery }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'k');
    expect(onQuery).toHaveBeenCalledWith('k');
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ rows: [], total: 0, active: null, query: 'zz' })} />
      </IntlProvider>,
    );
    expect(screen.getByText('No candidate matches this filter or search.')).toBeTruthy();
  });

  it('below tablet width the detail opens with focus on the candidate, and Back returns focus to their row', async () => {
    const { rerender } = show(view({ detailOpen: false }));
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ detailOpen: true })} />
      </IntlProvider>,
    );
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: scored[0]?.name ?? '' }));
    // A browser drops focus when the focused control is hidden.
    (document.activeElement as HTMLElement).blur();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ detailOpen: false })} />
      </IntlProvider>,
    );
    expect(document.activeElement).toBe(within(list()).getAllByRole('button')[0]);
  });

  it('the detail screen has a back arrow', async () => {
    const onBack = vi.fn();
    show(view({ detailOpen: true, onBack }));
    await userEvent.click(screen.getByRole('button', { name: 'Back to candidates' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('loads, and offers a retry on error', async () => {
    const { rerender } = show({ status: 'loading' });
    expect(screen.getByText('Loading the evidence…')).toBeTruthy();
    const onRetry = vi.fn();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={{ status: 'error', onRetry }} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('with nothing backed it points to a request, and with everyone backed to the ranking', () => {
    const { rerender } = show(view({ unbacked: 2 }), { onRequestUnbacked: () => {} });
    expect(screen.getByText(/Next: request evidence from 2 candidates with nothing backed/)).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceMatrix view={view({ topReady: true })} />
      </IntlProvider>,
    );
    expect(screen.getByRole('link', { name: 'See the ranking' })).toBeTruthy();
  });
});
