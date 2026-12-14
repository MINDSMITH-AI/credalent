// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  byBiggestGap,
  evidenceStats,
  type EvidenceMatrixView,
  type EvidenceRow,
  type ScoredRow,
} from '../domain/jobEvidence.ts';
import { EvidenceMatrix } from './EvidenceMatrix.tsx';

// AIV-P1-105, redesigned (EvidenceNum.dc.html): the Evidence page’s states, most of which the e2e spec does not reach.
// Synthetic cast only.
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
  requests: true,
  read: { count: 4, total: 4, unread: 0, all: 'yes' },
  stats: evidenceStats(scored),
  filter: 'all',
  counts: { all: 4, notAsked: 2, waiting: 2, undelivered: 0, replied: 0 },
  onFilter: () => {},
  selectedIds: [],
  onSelectedIds: () => {},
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

describe('EvidenceMatrix', () => {
  it('counts a bounced request apart from waiting (AIV-P1-497)', () => {
    const base = view();
    show({ ...base, stats: { ...base.stats, waiting: 1, undelivered: 1, replied: 0 } }, ask);
    expect(screen.getByText('0 replied, 1 waiting · 1 not delivered')).toBeTruthy();
  });

  it('draws the four tiles with their basis, and each row’s two numbers, squares and request line', () => {
    show(view(), ask);
    // Covers: sara 100, omar 60, arjun 100, priya 60 = 80 on average; backed: 60, 60, 0, 60 = 45.
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.getByText('45%')).toBeTruthy();
    expect(screen.getAllByText('Observed')).toHaveLength(4);
    expect(screen.getByText('0 replied, 2 waiting')).toBeTruthy();
    // Biggest gap first: Arjun (100 to verify), then Sara (40), then Omar and Priya (0) in ranking order.
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('link')[0]?.textContent);
    expect(names).toEqual(['Arjun Menon', 'Sara Al Qahtani', 'Omar Al Suwaidi', 'Priya Nair']);
    const sara = within(screen.getByRole('row', { name: /Sara Al Qahtani/ }));
    expect(sara.getByText('Sent Wed 18 Nov')).toBeTruthy();
    expect(
      sara.getByRole('img', {
        name: 'Skills, heaviest first: LLM systems in production: Supported, Arabic and bilingual NLP: Claimed in the CV',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Not needed')).toBeTruthy();
    expect(screen.getByText('Draft ready')).toBeTruthy();
  });

  it('opens each candidate’s evidence profile for this job', () => {
    show(view());
    expect(screen.getByRole('link', { name: 'Open Omar Al Suwaidi’s evidence' }).getAttribute('href')).toBe(
      `/app/candidates/omar?job=${JOB}`,
    );
  });

  it('is nothing but ink and words: no error colour or "fail"', () => {
    const { container } = show(view());
    expect(container.innerHTML).not.toMatch(/\b(err|danger|destructive|red)-|fail/i);
  });

  it('leaves the request column, filters, selection and request tiles out for a member who may not read requests', () => {
    show(view({ requests: false }));
    expect(screen.queryByRole('columnheader', { name: 'Request' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Filter candidates' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText('not asked yet')).toBeNull();
    // The two CV tiles stay.
    expect(screen.getByText('CVs cover the job')).toBeTruthy();
  });

  it('says "Not yet available", never a 0, for the averages with nobody ranked', () => {
    show(
      view({
        rows: [],
        stats: evidenceStats([]),
        counts: { all: 0, notAsked: 0, waiting: 0, undelivered: 0, replied: 0 },
      }),
      ask,
    );
    expect(screen.getAllByText('Not yet available')).toHaveLength(2);
  });

  it('filters by where the request stands, and reports a change', async () => {
    const onFilter = vi.fn();
    show(view({ onFilter }), ask);
    await userEvent.click(screen.getByRole('radio', { name: /Asked, waiting/ }));
    expect(onFilter).toHaveBeenCalledWith('waiting');
  });

  it('selects rows with checkboxes and reports the ids', async () => {
    const onSelectedIds = vi.fn();
    show(view({ onSelectedIds }), ask);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Arjun Menon' }));
    expect(onSelectedIds).toHaveBeenCalledWith(['arjun']);
    expect(screen.getByRole('checkbox', { name: 'Select all 4 shown' })).toBeTruthy();
  });

  it('offers the next step once the top 10 are ranked', () => {
    show(view({ topReady: true }));
    expect(screen.getByRole('link', { name: 'See the ranking' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/candidates`,
    );
  });

  it('says nobody is assessed yet, loads, and offers a retry on error', async () => {
    show(view({ rows: [], stats: evidenceStats([]) }));
    expect(screen.getByText('No one is assessed yet.')).toBeTruthy();
    cleanup();
    show({ status: 'loading' });
    expect(screen.getByText('Loading the evidence…')).toBeTruthy();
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

  it('with nothing to request there is no title-row button', () => {
    show(view(), { count: 0, onPreview: vi.fn(), preview: null });
    expect(screen.queryByRole('button', { name: /^Request evidence from \d/ })).toBeNull();
  });

  it('a row’s mail button opens that candidate’s draft, and only while no request is sent', async () => {
    const onRequestRow = vi.fn();
    show(view(), ask, undefined, onRequestRow);
    // Arjun (none, two claims) and Priya (draft, nothing on file for Arabic, AIV-P1-466) are asked for; Sara and Omar
    // were sent one.
    expect(
      screen.getAllByRole('button', { name: /^Request evidence from / }).map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Request evidence from Arjun Menon', 'Request evidence from Priya Nair']);
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from Arjun Menon' }));
    expect(onRequestRow).toHaveBeenCalledWith(expect.objectContaining({ personId: 'arjun' }));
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
  });

  it('offers no request button to a member who may not send requests (a hiring owner)', () => {
    show(view({ requests: false }));
    expect(screen.queryByRole('button', { name: /Request evidence/ })).toBeNull();
  });

  // AIV-P1-278: with anyone backed 0, the next step is to request evidence, never "Calibrate".
  it('Scenario: The Evidence tab points to evidence, not Calibrate', async () => {
    const onRequest = vi.fn();
    const unbacked = byBiggestGap(
      columns,
      raw.map((row) => ({ ...row, nothingBacked: true, needsMet: false, request: { status: 'none' as const } })),
    );
    show(view({ rows: unbacked, topReady: true, unbacked: 20 }), undefined, onRequest);
    expect(
      screen.getByRole('heading', { name: 'Next: request evidence from 20 candidates with nothing backed' }),
    ).toBeTruthy();
    expect(screen.queryByText(/Calibrate/)).toBeNull();
    expect(screen.getAllByText('Not sent')).toHaveLength(4);
    expect(screen.queryByText('Not needed')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from those with nothing backed' }));
    expect(onRequest).toHaveBeenCalledOnce();
  });

  it('with everyone backed, the ready card and its ranking link stay', () => {
    show(view({ topReady: true, unbacked: 0 }), undefined, vi.fn());
    expect(screen.queryByRole('heading', { name: /^Next: request evidence/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'See the ranking' })).toBeTruthy();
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
