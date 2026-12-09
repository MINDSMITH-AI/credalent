// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow, Skill } from '@/features/ranking/domain/ranking.ts';
import { CompareLink, GlanceSummary, GlanceWhy, SkillBars, WhereTheyStand } from './Glance.tsx';

// AIV-P1-264: board S.4's "QA Automation Engineer" with its 21 assessed applicants (board S.3), as the component sees
// them. Synthetic cast only (docs/00-product/personas.md; the board's one name outside it is renamed, as in S.3).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const skill = (name: string, weightPercent: number, levelNeeded: number, proven: number, claimed = proven): Skill => ({
  name,
  weightPercent,
  levelNeeded,
  proven,
  claimed,
});
// Priya Nair's 11 skills: "Test frameworks" is a level-5 claim on her CV with no item to inspect.
const priyaSkills = [
  skill('Automated test suites', 20, 4, 4),
  skill('CI test runs', 15, 4, 4),
  skill('Test data', 12, 2, 1),
  skill('Test frameworks', 10, 4, 0, 5),
  skill('Programming', 8, 4, 3),
  skill('Risk-based testing', 7, 3, 2),
  skill('Accessibility, performance', 6, 3, 3),
  skill('API and SQL', 6, 3, 3),
  skill('CI/CD and Git', 6, 3, 3),
  skill('Communication', 5, 3, 2),
  skill('Cross-browser, mobile', 5, 3, 3),
];

const row = (name: string, rank: number, backedScore: number, verifiedScore: number | null): CandidateRow => ({
  id: `a-${rank}`,
  personId: `p-${rank}`,
  name,
  stage: 'new',
  score: {
    rank,
    backedScore,
    upperBound: Math.min(100, backedScore + 8),
    verifiedScore,
    meetsNeed: 7,
    competencyCount: 11,
    confidence: 'Medium',
    missing: [],
    investigate: ['Test data', 'Risk-based testing'],
    skills: rank === 1 ? priyaSkills : [],
    band: null,
    assessedAt: new Date('2026-12-05T08:00:00.000Z'),
  },
});
const BOARD: [string, number][] = [
  ['Priya Nair', 82],
  ['Fatima Al Hammadi', 75],
  ['Hessa Al Mazrouei', 75],
  ['Daniel Novak', 75],
  ['Anjali Iyer', 64],
  ['Anna Schmidt', 59],
  ['Tarek Mansour', 57],
  ['Sneha Kulkarni', 56],
  ['Hala Saleh', 55],
  ['Kristine Dela Cruz', 50],
  ['Omar Al Suwaidi', 50],
  ['Paolo Garcia', 49],
  ['Rana Khoury', 49],
  ['Maria Santos', 49],
  ['Mark Reyes', 42],
  ['Noura Al Ketbi', 37],
  ['Sneha Iyer', 34],
  ['Lukas Schmidt', 33],
  ['Imran Qureshi', 33],
  ['Youssef Aziz', 30],
  ['Karim Nasser', 28],
];
// 59 of 82 is 72% verified.
const rows = BOARD.map(([name, match], i) => row(name, i + 1, match, i === 0 ? 59 : 20));
const priya = rows[0] as CandidateRow & { score: NonNullable<CandidateRow['score']> };

const show = (ui: React.ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const PRONOUNS = /\b(she|her|hers|he|him|his)\b/i;

describe('Scenario: The summary, reasons and proof of the top pick', () => {
  it('reads "82 of 100", "#1 of 21", "Interview" and the top pick line, then "72% verified" and "7/11 competencies at need"', () => {
    show(<GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />);
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    // One notation (AIV-P1-328): the backed score with its claim range, never "82%" (AGENTS.md 1.6).
    expect(
      summary.getByRole('img', { name: '82 of 100 backed by evidence · up to 90 if claims hold' }).textContent,
    ).toBe('82 of 100 backed by evidence · up to 90 if claims hold');
    summary.getByText('#1 of 21');
    summary.getByText('Interview');
    summary.getByText('Interview Priya Nair. Strongest match, and most of it is verified.');
    summary.getByText('72%');
    expect(summary.getByText('72%').parentElement?.textContent).toBe('72% verified');
    expect(summary.getByText('7/11').parentElement?.textContent).toBe('7/11 competencies at need');
  });

  it('"Why" lists the two strengths and the gap, in words with an icon', () => {
    show(<GlanceWhy skills={priyaSkills} />);
    const why = within(screen.getByRole('region', { name: 'Why' }));
    expect(why.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Automated test suites, inspected',
      'CI test runs, inspected',
      'Test data below what the job needs',
    ]);
  });
});

describe('Scenario: A claim is shown as from the CV and counts zero', () => {
  // SAFETY: mutation check: SkillBars passed `proven={s.claimed}` (the claim drawn solid) -> this test failed
  it('"Test frameworks" is striped and named "from the CV, not yet checked"; nothing of it is solid', () => {
    show(<SkillBars skills={priyaSkills} />);
    const bar = screen.getByRole('img', { name: /^Test frameworks:/ });
    expect(bar.getAttribute('aria-label')).toBe(
      'Test frameworks: 0 backed, up to 5 from the CV, not yet checked, need 4',
    );
    const solid = bar.querySelector('.score-solid:not([data-part])') as HTMLElement;
    const claimed = bar.querySelector('[data-part="claimed"]') as HTMLElement;
    expect(solid.style.width).toBe('0%');
    expect(claimed.style.width).toBe('100%');
    expect(bar.textContent).toBe('0 / 4');
    // A skill with nothing claimed above the backed level is named without "from the CV".
    expect(screen.getByRole('img', { name: /^Automated test suites:/ }).getAttribute('aria-label')).toBe(
      'Automated test suites: 4 backed, need 4',
    );
  });

  it('the score stays 82 of 100: the solid bar is the backed score, never the claim', () => {
    show(<GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />);
    const score = screen.getByRole('img', { name: /^82 of 100 backed by evidence/ });
    expect((score.querySelector('.score-solid:not([data-part])') as HTMLElement).style.width).toBe('82%');
  });
});

/** The viewed candidate's visible name above the strip: how much its two spacers grow, and whether it may wrap. */
function nameRow(board: CandidateRow[], personId: string, name: string) {
  const { container, unmount } = show(<WhereTheyStand rows={board} personId={personId} name={name} />);
  // The row just above the strip, in the flow.
  const above = container.querySelector('ol')?.previousElementSibling;
  const [before, label, after] = [...(above?.children ?? [])].map((el) => el as HTMLElement);
  if (!before || !label || !after) throw new Error('No name row above the strip');
  expect(label.textContent).toContain(name);
  const shown = {
    before: Number(before.style.flexGrow),
    after: Number(after.style.flexGrow),
    wraps:
      ['min-w-0', 'break-words'].every((c) => label.classList.contains(c)) &&
      !label.classList.contains('whitespace-nowrap'),
  };
  unmount();
  return shown;
}

describe('Scenario: Where they stand and what to ask', () => {
  // SAFETY: mutation check: the viewed dot given `bg-hl` -> this test failed
  it('plots all 21 by score, the viewed candidate in ink and named with the score, never the highlighter', () => {
    show(<WhereTheyStand rows={rows} personId="p-1" name="Priya Nair" />);
    const where = within(screen.getByRole('region', { name: 'Where Priya Nair stands' }));
    const plot = where.getByRole('list', { name: '21 candidates by score, from 20 to 100' });
    expect(within(plot).getAllByRole('listitem')).toHaveLength(21);
    const self = plot.querySelector('[data-self]') as HTMLElement;
    const dot = self.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(dot.className).toContain('bg-text');
    // The whole region, the visible name above the strip included.
    expect(screen.getByRole('region', { name: 'Where Priya Nair stands' }).outerHTML).not.toMatch(/bg-hl|--hl|text-hl/);
    // Visible, not only to assistive technology: the dot is named for a screen reader, and the name is shown above it.
    expect(within(self).getByText('Priya Nair, 82 of 100, top pick')).toBeTruthy();
    expect(where.getAllByText('Priya Nair, 82 of 100, top pick', { ignore: '.sr-only' })).toHaveLength(1);
    where.getByText('Karim Nasser, 28 of 100');
  });

  // AIV-P1-073: at 85 of 100 a name centred on its dot ran past a 390 px phone (page-gutters.spec.ts). jsdom has no
  // layout, so the spacers are read: growing by the dot's share each side keeps the name over its dot and inside the
  // strip. Checked to fail with the old name centred on the dot put back.
  it('the viewed name sits between spacers that grow by its share of the strip, and wraps if it must', () => {
    const near = (shown: ReturnType<typeof nameRow>, before: number) => {
      expect(shown.before).toBeCloseTo(before);
      expect(shown.after).toBeCloseTo(1 - before);
      expect(shown.wraps).toBe(true);
    };
    near(nameRow(rows, 'p-21', 'Karim Nasser'), 0.1); // 28 on a strip from 20: near its start
    near(nameRow(rows, 'p-6', 'Anna Schmidt'), 0.4875); // 59: the middle
    near(nameRow(rows, 'p-1', 'Priya Nair'), 0.775); // 82: near its end
    // The boundary: a full score's name ends with the strip.
    const full = rows.map((r) =>
      r.personId === 'p-1' && r.score ? { ...r, score: { ...r.score, backedScore: 100 } } : r,
    );
    near(nameRow(full, 'p-1', 'Priya Nair'), 1);
  });

  it("another candidate's page: their dot is ink, the top pick is named, and no dot is yellow", () => {
    show(<WhereTheyStand rows={rows} personId="p-2" name="Fatima Al Hammadi" />);
    const plot = screen.getByRole('list', { name: /candidates by score/ });
    const self = plot.querySelector('[data-self]') as HTMLElement;
    expect(within(self).getByText('Fatima Al Hammadi, 75 of 100')).toBeTruthy();
    expect(screen.getAllByText('Fatima Al Hammadi, 75 of 100', { ignore: '.sr-only' })).toHaveLength(1);
    expect((self.querySelector('span[aria-hidden="true"]') as HTMLElement).className).toContain('bg-text');
    expect(screen.getByRole('region', { name: 'Where Fatima Al Hammadi stands' }).outerHTML).not.toMatch(
      /bg-hl|--hl|text-hl/,
    );
    expect(within(plot).getByText('Priya Nair, 82 of 100, top pick')).toBeTruthy();
  });

  it('no copy names the candidate with a gendered pronoun', () => {
    show(
      <>
        <GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />
        <GlanceWhy skills={priyaSkills} />
        <WhereTheyStand rows={rows} personId="p-1" name="Priya Nair" />
        <SkillBars skills={priyaSkills} />
      </>,
    );
    expect(document.body.textContent).not.toMatch(PRONOUNS);
    for (const el of document.querySelectorAll('[aria-label]'))
      expect(el.getAttribute('aria-label')).not.toMatch(PRONOUNS);
  });
});

describe('Scenario Outline: Empty, loading, error and not-allowed states', () => {
  it('no evidence beyond the CV: "0 of 100", verified "not yet available", "Needs evidence"', () => {
    const cvOnly = row('Priya Nair', 21, 0, null);
    show(
      <GlanceSummary row={cvOnly} rows={[...rows.slice(1), cvOnly]} name="Priya Nair" cvFacts={null} actions={null} />,
    );
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    expect(summary.getByRole('img', { name: /^0 of 100 backed by evidence/ }).textContent).toMatch(/^0 of 100/);
    summary.getByText('Needs evidence');
    summary.getByText('Too little is inspected to tell yet. Request evidence from Priya Nair.');
    expect(summary.getByText('Not yet available').closest('p')?.textContent).toBe('Not yet available verified');
  });
});

describe('"Compare with #2 and #3"', () => {
  it('opens the compare page with the candidate and the next two, by opaque ids', () => {
    show(<CompareLink rows={rows} personId="p-1" jobId="j-1" />);
    const link = screen.getByRole('link', { name: 'Compare with #2 and #3' });
    expect(link.getAttribute('href')).toBe('/app/jobs/j-1/compare?ids=p-1,p-2,p-3');
  });

  it('with one other assessed candidate, compares with that one', () => {
    show(<CompareLink rows={rows.slice(0, 2)} personId="p-2" jobId="j-1" />);
    screen.getByRole('link', { name: 'Compare with #1' });
  });
});
