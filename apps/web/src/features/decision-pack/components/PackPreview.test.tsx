// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import type { PackPreview as Preview } from '../domain/pack.ts';
import { PackPreview } from './PackPreview.tsx';

// AIV-P1-116, AIV-P1-551: the pack as the hiring owner will see it: the recruiter's frame around the client's own
// report (ClientPage.tsx), from the same pack data. The report's states and feedback are proven on the shared link
// (app/(client)/share/[token]/ClientShare.test.tsx). Synthetic cast and ids only.
vi.mock('next/image', () => ({ default: () => null }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const row = (competencyId: string, name: string, proven: number, claimed: number, needed: number) => ({
  competencyId,
  name,
  proven,
  claimed,
  needed,
});
const READY = {
  status: 'ready' as const,
  summary: {
    strengths: [
      {
        text: 'The candidate authored 412 of 460 commits in llm-eval-harness.',
        citations: [{ itemId: id(20), label: 'llm-eval-harness', quote: 'authored 412 of 460 commits', claim: false }],
      },
    ],
    risks: [
      {
        text: 'Raised answer accuracy, says the CV.',
        citations: [
          { itemId: id(21), label: 'CV, page 1', quote: 'raised answer accuracy from 71% to 88%', claim: true },
        ],
      },
    ],
    round1: null,
    recommendation: {
      action: 'advance' as const,
      focus: 'Cost and reliability',
      citations: [{ itemId: null, label: 'Assessment', quote: 'Work meets the need', claim: false }],
    },
  },
};
const preview: Preview = {
  workspace: 'Gulf Talent Partners',
  name: 'Round 2 shortlist',
  job: 'Senior AI Engineer',
  preparedFor: 'Falcon Pay',
  competencies: [{ competencyId: id(10), name: 'LLM systems in production', weightPercent: 100, needed: 3 }],
  counts: { cvsRead: 12, assessed: 4, asOf: new Date('2026-11-17T08:00:00.000Z') },
  // 21:30 UTC is 17 Nov in Dubai.
  preparedAt: new Date('2026-11-16T21:30:00.000Z'),
  note: 'Sara and Arjun are both free next week.',
  decided: null,
  members: [
    {
      candidateId: id(1),
      name: 'Sara Al Qahtani',
      backedScore: 68,
      upperBound: 84,
      facts: {
        notice: 30,
        salary: { minMinor: 3_500_000, maxMinor: 4_500_000, currency: 'AED' },
        location: 'Dubai',
        languages: ['English', 'Arabic'],
        availability: 'Weekdays after 4 pm',
      },
      levels: [row(id(10), 'LLM systems in production', 4, 4, 3)],
      questions: {
        status: 'suggested',
        questions: [
          { text: 'Walk me through how you measured answer accuracy.', sources: ['CV, page 1', null] },
          {
            text: 'Why does this check wait three seconds?',
            sources: [],
            // AIV-P1-191: a single line reads "line 44", a range "lines 41–44".
            code: [
              { file: 'checkout.spec.ts', startLine: 44, endLine: 44 },
              { file: 'login.spec.ts', startLine: 41, endLine: 44 },
            ],
          },
        ],
      },
      decision: null,
      summary: READY,
    },
    {
      candidateId: id(2),
      name: 'Arjun Menon',
      backedScore: 0,
      upperBound: 40,
      facts: null,
      levels: null,
      questions: { status: 'stale' },
      decision: null,
      summary: READY,
    },
    {
      candidateId: id(3),
      name: 'Huda Al Mansoori',
      backedScore: 61,
      upperBound: 61,
      facts: null,
      levels: null,
      questions: { status: 'not_suggested' },
      decision: null,
      summary: { status: 'unavailable', strengths: [row(id(10), 'LLM systems in production', 3, 3, 3)], risks: [] },
    },
  ],
};

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /\+?\d[\d\s().-]{7,}\d/;
const INK: BrandingView = {
  name: 'Gulf Talent Partners',
  logoSrc: null,
  accent: 'ink',
  brandColor: null,
  onBrand: null,
};

const show = (over: Partial<Preview> = {}, branding = INK) =>
  render(
    <IntlProvider {...intl}>
      <PackPreview jobId={id(30)} packId={id(31)} preview={{ ...preview, ...over }} branding={branding} />
    </IntlProvider>,
  );
const open = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: `Review ${name}` }));
  return screen.getByRole('region', { name });
};

describe('PackPreview: the client’s report as the hiring owner will see it (AIV-P1-551)', () => {
  it('Scenario: the frame adds only the badge, the not-shared line and Back; the report is the client’s', () => {
    show();
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.getByText(/^Not shared yet/)).toBeTruthy();
    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Back to the pack', `/app/jobs/${id(30)}/packs/${id(31)}`],
    ]);
    // One heading level below the recruiter's job header: the job is an h2 here, an h1 on the link.
    expect(screen.getByRole('heading', { level: 2, name: 'Senior AI Engineer' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: '3 candidates for review' })).toBeTruthy();
    // AIV-P1-694: the candidates are a real table, one header cell per column.
    const table = screen.getByRole('table', { name: 'Candidates for review' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    expect(document.body.textContent).toContain('Shortlist for Falcon Pay/ 17 November 2026');
    expect(document.body.textContent).toContain('Sara and Arjun are both free next week.');
    expect(document.body.textContent).toContain('Powered by Credalent');
    // No landmarks of its own inside the recruiter's page.
    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
  });

  it('Scenario: No branding set: the "GT" tile on the default ink accent; a brand colour heads it instead', () => {
    show();
    const tile = screen.getByRole('img', { name: 'Gulf Talent Partners logo' });
    expect(tile.textContent).toBe('GT');
    expect(tile.className).toContain('bg-accent-ink');
    cleanup();
    const { container } = show({}, { ...INK, brandColor: '#0B3D5C', onBrand: '#FFFFFF' });
    expect((container.querySelector('[style*="--agency"]') as HTMLElement).style.getPropertyValue('--agency')).toBe(
      '#0B3D5C',
    );
  });

  it('Scenario: A single amount reads as one figure, with no "to" (AIV-P1-723)', async () => {
    const [sara, ...rest] = preview.members;
    if (!sara?.facts) throw new Error('the fixture has Sara’s facts');
    const salary = { minMinor: 3_500_000, maxMinor: 3_500_000, currency: 'AED' as const };
    show({ members: [{ ...sara, facts: { ...sara.facts, salary } }, ...rest] });
    const region = await open('Sara Al Qahtani');
    expect(region.textContent?.replaceAll('\u00a0', ' ')).toContain('Salary expectation AED 35,000 a month');
  });

  // SAFETY: mutation check: Sources showed a claim's quote through EvidenceHighlight -> this test failed
  it('Scenario: Review shows the cited, highlighted evidence; a CV line stays a claim, never highlighted', async () => {
    show();
    expect(screen.getByRole('img', { name: '68 of 100 backed by evidence · up to 84 if claims hold' })).toBeTruthy();
    const sara = await open('Sara Al Qahtani');
    expect(within(sara).getByText('authored 412 of 460 commits').closest('mark')?.className).toMatch(/\bbg-hl\b/);
    expect(within(sara).getByText('raised answer accuracy from 71% to 88%').closest('mark')).toBeNull();
    expect(within(sara).getAllByText('Claim, not yet shown in work').length).toBeGreaterThan(0);
    expect(within(sara).getByText('Credalent suggests')).toBeTruthy();
    expect(
      within(sara)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toContain(
      'Why does this check wait three seconds?Source: checkout.spec.ts, line 44 · Source: login.spec.ts, lines 41–44',
    );
    expect(
      within(sara)
        .getAllByRole('listitem')
        .some(
          (li) =>
            li.textContent ===
            'Walk me through how you measured answer accuracy.Source: CV, page 1 · Source: the job’s scoring guide',
        ),
    ).toBe(true);
  });

  it('Scenario: What the recruiter knows, labelled as not checked by Credalent', async () => {
    show();
    const sara = await open('Sara Al Qahtani');
    const box = within(sara).getByText('From the recruiter · not checked by Credalent').parentElement as HTMLElement;
    expect(
      within(box)
        .getAllByRole('definition')
        .map((dd) => dd.parentElement?.textContent?.replaceAll(' ', ' ')),
    ).toEqual([
      'Notice period 30 days',
      'Salary expectation AED 35,000 to 45,000 a month',
      'Location Dubai',
      'Languages English, Arabic',
      'Free for interview Weekdays after 4 pm',
    ]);
  });

  // SAFETY: mutation check: strongestOf ignored a backed score of 0 -> this test failed (Arjun's row named a strength)
  it('Scenario: Thin evidence is a gap, never a reason to pass', async () => {
    show();
    const arjun = await open('Arjun Menon');
    expect(arjun.textContent).toContain('No inspected work yet. A gap to close, not a reason to pass.');
    expect(arjun.querySelector('mark')).toBeNull();
    expect(arjun.textContent).toContain('Questions are being updated for the latest evidence.');
    expect(screen.getAllByText('No inspected work yet. A gap to close, not a reason to pass.').length).toBe(2);
  });

  it('Scenario Outline: an unavailable summary shows the competencies met and short', async () => {
    show();
    const huda = await open('Huda Al Mansoori');
    expect(within(huda).getByRole('list', { name: 'Backed by their work' }).textContent).toContain(
      'LLM systems in production',
    );
    expect(screen.getAllByText('No claim increase')).toHaveLength(1);
    expect(screen.getByText('LLM systems in production at the level the job needs')).toBeTruthy();
  });

  // SAFETY: mutation check: dropped `!choices ||` from ClientPage's readOnly -> this test failed
  // SAFETY: mutation check: rendered "sara.alqahtani@example.com" in the preview's report -> this test failed
  it('Scenario: The feedback is shown but records nothing in the preview, and nothing private is shown', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    await open('Sara Al Qahtani');
    for (const radio of screen.getAllByRole('radio')) expect(radio.matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Review feedback' })).toBeNull();
    expect(container.textContent).not.toMatch(EMAIL);
    expect(container.textContent).not.toMatch(PHONE);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });

  // AIV-P1-287 "Round wording follows the round plan": the recipient reads the round the recruiter's page names.
  it('a decided "advance" names the next round, or the next stage with none', async () => {
    const decided = { by: 'Ayesha Perera', at: new Date('2026-12-06T09:00:00.000Z') };
    const members = preview.members.map((m) => ({ ...m, decision: 'advance' as const }));
    show({ decided, members, nextRound: { n: 2, name: null } });
    expect((await open('Sara Al Qahtani')).textContent).toContain('Decision: Advance to Round 2');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    cleanup();
    show({ decided, members });
    expect((await open('Sara Al Qahtani')).textContent).toContain('Decision: Advance to the next stage');
  });
});
