// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

// The Evidence page, redesigned (Dec 2026): summary, status cards, one table with opening rows. The states the e2e
// specs do not reach. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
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
    request: { status: 'sent', sentAt: '2026-11-18T06:00:00.000Z' },
  },
  {
    personId: 'omar',
    name: 'Omar Al Suwaidi',
    cells: { llm: 'supporting', arabic: null },
    ...backed,
    request: { status: 'quiet', sentAt: '2026-11-10T06:00:00.000Z' },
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
    request: { status: 'draft', sentAt: null },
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
  read: { count: 4, total: 4, unread: 0, all: 'yes' },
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
  expanded: new Map(),
  onExpand: () => {},
  onRetryRow: () => {},
  topReady: false,
  unbacked: 0,
  ...over,
});
const show = (
  v: Parameters<typeof EvidenceMatrix>[0]['view'],
  request?: Parameters<typeof EvidenceMatrix>[0]['request'],
  onRequestUnbacked?: () => void,
  onRequestRow?: (row: ScoredRow) => void,
) =>
  render(
    <IntlProvider {...intl}>
      <EvidenceMatrix view={v} request={request} onRequestUnbacked={onRequestUnbacked} onRequestRow={onRequestRow} />
    </IntlProvider>,
  );
const ask = { count: 0, onPreview: () => {}, preview: null };
const table = () => screen.getByRole('table', { name: 'Evidence by candidate, biggest gap first' });
const rowOf = (name: string) => within(table()).getByRole('row', { name: new RegExp(name) });

describe('EvidenceMatrix', () => {
  it('sums up in one line: assessed against the skills, the figures and their basis', () => {
    show(view(), ask);
    expect(screen.getByRole('heading', { level: 2, name: 'Evidence requests' })).toBeTruthy();
    expect(screen.getByText(/^4 candidates assessed against 2 skills/)).toBeTruthy();
    const facts = within(screen.getByRole('list', { name: 'Evidence figures' }));
    // Covers: sara 100, omar 60, arjun 100, priya 60 = 80 on average; backed: 60, 60, 0, 60 = 45.
    expect(facts.getByText('CV coverage 80%')).toBeTruthy();
    expect(facts.getByText('45% backed by work')).toBeTruthy();
    expect(facts.getByText('2 requests sent')).toBeTruthy();
    expect(facts.getByText('4 candidates assessed')).toBeTruthy();
    expect(facts.getByText('2 competencies assessed')).toBeTruthy();
    expect(facts.getByText('Observed')).toBeTruthy();
  });

  it('says "Not yet available", never a 0, for the averages with nobody assessed, and that no one is assessed', () => {
    show(
      view({
        rows: [],
        total: 0,
        stats: evidenceStats([]),
        counts: { all: 0, notAsked: 0, waiting: 0, undelivered: 0, replied: 0 },
      }),
      ask,
    );
    expect(screen.getByText('CV coverage Not yet available')).toBeTruthy();
    expect(screen.getByText('No one is assessed yet.')).toBeTruthy();
  });

  it('filters by the status cards, which are toggle buttons; pressing the pressed card shows everyone', async () => {
    const onFilter = vi.fn();
    show(view({ onFilter }), ask);
    const cards = within(screen.getByRole('group', { name: 'Show candidates by request status' }));
    const waiting = cards.getByRole('button', { name: /Waiting for reply/ });
    expect(waiting.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(waiting);
    expect(onFilter).toHaveBeenLastCalledWith('waiting');
    cleanup();
    show(view({ filter: 'waiting', onFilter }), ask);
    const pressed = screen.getByRole('button', { name: /Waiting for reply/, pressed: true });
    await userEvent.click(pressed);
    expect(onFilter).toHaveBeenLastCalledWith('all');
    expect(screen.getByRole('heading', { level: 3, name: 'Waiting for reply' })).toBeTruthy();
  });

  it('marks bounced requests with the warning colour, an icon and the word', () => {
    show(view({ counts: { all: 4, notAsked: 2, waiting: 1, undelivered: 1, replied: 0 } }), ask);
    const card = screen.getByRole('button', { name: /Not delivered/ });
    expect(card.className).toContain('bg-warn-bg');
    expect(card.querySelector('svg')).toBeTruthy();
    expect(card.textContent).toContain('Check addresses');
  });

  it('lists the rows in the order given, with each one’s numbers, squares and request line', () => {
    show(view(), ask);
    // Biggest gap first: Arjun (100 to verify), then Sara (40), then Omar and Priya (0) in ranking order.
    const names = within(table())
      .getAllByRole('button', { expanded: false })
      .map((b) => b.textContent);
    expect(names).toEqual(['Arjun Menon', 'Sara Al Qahtani', 'Omar Al Suwaidi', 'Priya Nair']);
    const sara = within(rowOf('Sara Al Qahtani'));
    expect(sara.getAllByText('Sent Wed 18 Nov')[0]).toBeTruthy();
    expect(sara.getAllByText('Waiting for reply')[0]).toBeTruthy();
    expect(
      sara.getAllByRole('img', {
        name: 'Skills, heaviest first: LLM systems in production: Supported, Arabic and bilingual NLP: Claimed in the CV',
      })[0],
    ).toBeTruthy();
    expect(screen.getAllByText('Not needed')[0]).toBeTruthy();
    expect(screen.getAllByText('Draft ready')[0]).toBeTruthy();
  });

  it('opens each candidate’s evidence profile for this job', () => {
    show(view());
    expect(screen.getByRole('link', { name: 'Open Omar Al Suwaidi’s evidence' }).getAttribute('href')).toBe(
      `/app/candidates/omar?job=${JOB}`,
    );
  });

  // The search box's own invalid state is the shared Input's; the table and cards are what this page draws.
  it('is nothing but ink and words: no error colour or "fail"', () => {
    show(view());
    expect(table().innerHTML + screen.getByRole('list', { name: 'Evidence figures' }).innerHTML).not.toMatch(
      /\b(err|danger|destructive|red)-|fail/i,
    );
  });

  it('leaves the cards, checkboxes, status column and request actions out for a member who may not read requests', () => {
    show(view({ requests: false }));
    expect(screen.queryByRole('group', { name: 'Show candidates by request status' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Request status' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Request/ })).toBeNull();
    expect(screen.queryByText(/requests? sent/)).toBeNull();
    expect(screen.getByText('CV coverage 80%')).toBeTruthy();
  });

  // SAFETY: mutation check: `selectable` returning true for every row -> this test failed (Sara and Omar had a box)
  it('Scenario: only candidates not yet asked can be ticked, so nobody is asked twice', async () => {
    const onToggleRow = vi.fn();
    show(view({ onToggleRow }), ask);
    // Arjun (none) and Priya (draft) are not asked yet; Sara and Omar were sent one.
    expect(
      within(table())
        .getAllByRole('checkbox')
        .map((b) => b.closest('label')?.textContent),
    ).toEqual([
      'Select the 2 filtered candidates not yet asked, across pages',
      'Select Arjun Menon',
      'Select Priya Nair',
    ]);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Arjun Menon' }));
    expect(onToggleRow).toHaveBeenCalledWith('arjun');
  });

  it('the header checkbox says its scope, ticks it, and the count and Clear selection follow', async () => {
    const onToggleScope = vi.fn();
    const onClearSelection = vi.fn();
    const arjun = scored.find((r) => r.personId === 'arjun') as ScoredRow;
    show(view({ onToggleScope, onClearSelection, selectedRows: [arjun] }), ask);
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Select the 2 filtered candidates not yet asked, across pages' }),
    );
    expect(onToggleScope).toHaveBeenCalledOnce();
    expect(screen.getByText('1 selected')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(onClearSelection).toHaveBeenCalledOnce();
  });

  it('offers each row the next step of its own flow', async () => {
    const onRequestRow = vi.fn();
    const rows = byBiggestGap(columns, [
      ...raw,
      {
        personId: 'hala',
        name: 'Hala Saleh',
        cells: {},
        ...backed,
        request: { status: 'sent', sentAt: '2026-11-18T06:00:00.000Z', undelivered: true },
      },
      {
        personId: 'noor',
        name: 'Noor Haddad',
        cells: {},
        ...backed,
        request: { status: 'answered', sentAt: '2026-11-18T06:00:00.000Z' },
      },
    ]);
    show(view({ rows }), ask, undefined, onRequestRow);
    expect(
      screen.getAllByRole('button', { name: /^Request evidence from / }).map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Request evidence from Arjun Menon', 'Request evidence from Priya Nair']);
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from Arjun Menon' }));
    expect(onRequestRow).toHaveBeenCalledWith(expect.objectContaining({ personId: 'arjun' }));
    expect(screen.getByRole('link', { name: /^View status of Sara Al Qahtani/ }).getAttribute('href')).toBe(
      `/app/candidates/sara?job=${JOB}`,
    );
    expect(screen.getByRole('link', { name: /^Check email: Hala Saleh/ }).getAttribute('href')).toBe('/app#needs-you');
    expect(screen.getByRole('link', { name: 'Review reply from Noor Haddad' }).getAttribute('href')).toBe(
      `/app/candidates/noor?job=${JOB}#answers`,
    );
  });

  // SAFETY: mutation check: restored the old `row.toVerify > 0` condition -> this test failed (Hala had no button)
  it('Scenario: The Evidence page offers a request on every row that needs one, and none where all is backed (AIV-P1-466)', () => {
    const rows = byBiggestGap(columns, [
      {
        personId: 'hala',
        name: 'Hala Saleh',
        cells: {},
        nothingBacked: true,
        needsMet: false,
        request: { status: 'none' },
      },
      {
        personId: 'noor',
        name: 'Noor Haddad',
        cells: Object.fromEntries(columns.map((c) => [c.competencyId, 'medium' as const])),
        nothingBacked: false,
        needsMet: true,
        request: { status: 'none' },
      },
    ]);
    show(view({ rows }), ask, undefined, vi.fn());
    expect(screen.getByRole('button', { name: 'Request evidence from Hala Saleh' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request evidence from Noor Haddad' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select Noor Haddad' })).toBeNull();
  });

  it('searches, sorts and pages through the callbacks it is given', async () => {
    const onQuery = vi.fn();
    const onSort = vi.fn();
    const onPage = vi.fn();
    show(view({ onQuery, onSort, onPage, pages: 3, total: 24 }), ask);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'a');
    expect(onQuery).toHaveBeenCalledWith('a');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'name');
    expect(onSort).toHaveBeenCalledWith('name');
    expect(screen.getByText('1–4 of 24')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it('says so when the filter or search leaves nobody', () => {
    show(view({ rows: [], total: 0 }), ask);
    expect(screen.getByText('No candidate matches this filter or search.')).toBeTruthy();
  });

  it('opens a row: every competency, what backs it, the CV claims, what is missing and what to ask next', async () => {
    const onExpand = vi.fn();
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
    show(view({ onExpand, expanded: new Map([['sara', ready]]) }), ask);
    const toggle = within(table()).getByRole('button', { name: 'Sara Al Qahtani', expanded: true });
    await userEvent.click(toggle);
    expect(onExpand).toHaveBeenCalledWith('sara');
    const detail = within(document.getElementById(toggle.getAttribute('aria-controls') ?? '') as HTMLElement);
    expect(detail.getByText('Shipped an evaluation harness')).toBeTruthy();
    expect(detail.getByText('Strong')).toBeTruthy();
    expect(detail.getByText('CV claims, counted zero')).toBeTruthy();
    expect(detail.getByText('Bilingual search')).toBeTruthy();
    expect(detail.getByText('Ask next: work that shows Arabic and bilingual NLP.')).toBeTruthy();
    expect(detail.queryByText('Ask next: work that shows LLM systems in production.')).toBeNull();
    expect(detail.getByRole('link', { name: /llm-eval-harness/ }).getAttribute('href')).toBe(
      'https://code.credalent.example/eval',
    );
    expect(detail.getByText('Request: Sent Wed 18 Nov')).toBeTruthy();
  });

  it('an opened row says nothing is on file, and offers a retry when its read failed', async () => {
    const onRetryRow = vi.fn();
    show(
      view({
        onRetryRow,
        expanded: new Map<string, RowEvidence>([
          ['omar', { status: 'ready', cards: [] }],
          ['arjun', { status: 'failed' }],
        ]),
      }),
      ask,
    );
    expect(screen.getByText('Nothing on file for this skill yet.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryRow).toHaveBeenCalledWith('arjun');
  });

  it('loads, and offers a retry on error', async () => {
    show({ status: 'loading' });
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    cleanup();
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByText('We could not load the evidence. Try again.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('Scenario: Preview, then send (AIV-P1-107): "Request evidence from 3" opens the preview it is given', async () => {
    const onPreview = vi.fn();
    show(view(), { count: 3, onPreview, preview: <p>the shared preview</p> });
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from 3' }));
    expect(onPreview).toHaveBeenCalledOnce();
    expect(screen.getByText('the shared preview')).toBeTruthy();
  });

  it('with nothing ticked or drafted the primary action waits, and says why', () => {
    show(view(), { count: 0, onPreview: vi.fn(), preview: null });
    expect(screen.queryByRole('button', { name: /^Request evidence from \d/ })).toBeNull();
    const button = screen.getByRole('button', { name: 'Request evidence' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('Tick candidates not yet asked, or open a row’s Request.')).toBeTruthy();
  });

  // AIV-P1-278: with anyone backed 0, the next step is to request evidence, never "Calibrate".
  it('Scenario: The Evidence tab points to evidence, not Calibrate', async () => {
    const onRequest = vi.fn();
    show(view({ topReady: true, unbacked: 20 }), undefined, onRequest);
    expect(
      screen.getByRole('heading', { name: 'Next: request evidence from 20 candidates with nothing backed' }),
    ).toBeTruthy();
    expect(screen.queryByText(/Calibrate/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from those with nothing backed' }));
    expect(onRequest).toHaveBeenCalledOnce();
  });

  it('with everyone backed, the ready card and its ranking link stay', () => {
    show(view({ topReady: true, unbacked: 0 }), undefined, vi.fn());
    expect(screen.queryByRole('heading', { name: /^Next: request evidence/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'See the ranking' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/candidates`,
    );
  });

  it('a member who may not request evidence reads the next step with no button', () => {
    show(view({ requests: false, unbacked: 3 }));
    expect(
      screen.getByRole('heading', { name: 'Next: request evidence from 3 candidates with nothing backed' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Request evidence from those with nothing backed' })).toBeNull();
  });
});

// AIV-P1-530: a supported skill is the score colour. SAFETY: mutation check: bg-text/55 -> this test failed
it('draws a supported square in the score colour and none in ink', () => {
  const { container } = show(view(), ask);
  const squares = [...container.querySelectorAll('i')].map((i) => i.className);
  expect(squares.some((c) => c.includes('score-solid'))).toBe(true);
  expect(squares.some((c) => c.includes('bg-text'))).toBe(false);
});
