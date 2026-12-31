// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CandidateRow, Skill } from '@/features/ranking/domain/ranking.ts';
import { Menu } from '@credalent/ui';
import userEvent from '@testing-library/user-event';
import { useTranslations } from '@credalent/i18n/react';
import { compareItem, GlanceActions, GlanceSummary, GlanceWhy } from './Glance.tsx';

// Candidate profile redesign (board 5.2c) on AIV-P1-264: board S.4's "QA Automation Engineer" with its 21 assessed applicants (board S.3), as the component sees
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
  points: 0,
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
// 59 of 82 is 72% confirmed by a second source.
const rows = BOARD.map(([name, match], i) => row(name, i + 1, match, i === 0 ? 59 : 20));
const priya = rows[0] as CandidateRow & { score: NonNullable<CandidateRow['score']> };

const show = (ui: React.ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const PRONOUNS = /\b(she|her|hers|he|him|his)\b/i;

const unassessed = (n: number): CandidateRow => ({ ...row(`Applicant ${n}`, n, 0, 0), score: null });

describe('Scenario: The summary, reasons and proof of the top pick', () => {
  it('reads "82 of 100", "Top pick", "#1 of 21", "Interview" and the top pick line, then "72% confirmed by a second source" and "7/11 at the needed level"', () => {
    show(<GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />);
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    // One notation (AIV-P1-328): the backed score with its claim range, never "82%" (AGENTS.md 1.6).
    summary.getByRole('img', { name: '82 of 100 backed by evidence · up to 90 if claims hold' });
    summary.getByText('82 of 100 backed by evidence · up to 90 if claims hold', { selector: 'p' });
    // No highlighter anywhere in the band: the top pick is a Chip with its word.
    expect(summary.getByText('Top pick').className).toContain('rounded-tag');
    // The band pins the dark tokens: the light Ring arc on the panel is below 3:1.
    expect(
      screen.getByRole('region', { name: 'At a glance' }).querySelector('.bg-panel')?.getAttribute('data-theme'),
    ).toBe('dark');
    expect(screen.getByRole('region', { name: 'At a glance' }).querySelectorAll('.bg-hl, .text-hl')).toHaveLength(0);
    summary.getByText('#1 of 21');
    summary.getByText('Interview');
    summary.getByText('Interview Priya Nair. Strongest match, and most of it is confirmed by a second source.');
    summary.getByText('72%');
    // Each figure is a Kpi: its label, then the figure with its "Observed" basis.
    const kpi = (label: string) => summary.getByText(label).parentElement as HTMLElement;
    expect(kpi('confirmed by a second source').textContent).toBe('confirmed by a second source72%Observed');
    expect(kpi('at the needed level').textContent).toContain('7/11');
    expect(kpi('for this job').textContent).toContain('#1 of 21');
    // The Stat beside the ring: the claim range, never the backed score (the ring and caption carry the 82).
    summary.getByText('Up to 90');
    summary.getByText('if the claims hold');
    expect(summary.queryByText(/^Up to 82/)).toBeNull();
  });

  // SAFETY: mutation check: the `upperBound > backedScore` guard removed -> this test failed ("Up to 82" was drawn).
  it('nothing rests on a claim: no "Up to N" Stat', () => {
    const base = rows[0] as CandidateRow;
    const settled = { ...base, score: { ...(base.score as NonNullable<CandidateRow['score']>), upperBound: 82 } };
    show(<GlanceSummary row={settled} rows={[settled]} name="Priya Nair" cvFacts={null} actions={null} />);
    expect(screen.queryByText(/^Up to/)).toBeNull();
    expect(screen.queryByText('if the claims hold')).toBeNull();
  });

  it('counts everyone on the job and says how many are not assessed yet (AIV-P1-488)', () => {
    show(
      <GlanceSummary
        row={priya}
        rows={[priya, unassessed(2), unassessed(3)]}
        name="Priya Nair"
        cvFacts={null}
        actions={null}
      />,
    );
    screen.getByText('#1 of 3');
    screen.getByText('2 not assessed yet');
  });

  // AIV-P2-164 (B6): the tile states the band as the fit line and "Across your jobs" do, never its first position alone.
  it('states a shared claims-only band as "Tied #7–19 of 22"', () => {
    const base = rows[1] as CandidateRow;
    const tied = { ...base, score: { ...(base.score as NonNullable<CandidateRow['score']>), rank: 7, tiedTo: 19 } };
    show(<GlanceSummary row={tied} rows={rows} name="Fatima Al Hammadi" cvFacts={null} actions={null} />);
    screen.getByText('Tied #7–19 of 21');
  });

  it('never calls someone "Top pick" while the headline says too little is inspected', () => {
    const base = rows[0] as CandidateRow;
    const thin = { ...base, score: { ...(base.score as NonNullable<CandidateRow['score']>), backedScore: 30 } };
    show(<GlanceSummary row={thin} rows={[thin]} name="Priya Nair" cvFacts={null} actions={null} />);
    screen.getByText('Too little is inspected to tell yet. Request evidence from Priya Nair.');
    expect(screen.queryByText('Top pick')).toBeNull();
  });

  it("another candidate's band names no top pick", () => {
    const fatima = rows[1] as CandidateRow;
    show(<GlanceSummary row={fatima} rows={rows} name="Fatima Al Hammadi" cvFacts={null} actions={null} />);
    expect(screen.queryByText('Top pick')).toBeNull();
    screen.getByText('#2 of 21');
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

describe('Scenario: A claim counts zero in the score', () => {
  // SAFETY: mutation check: the ring given `value={score.upperBound}` -> this test failed
  it("the ring is the backed score, 82 of 100, never the claim range's upper bound", () => {
    show(<GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />);
    const score = screen.getByRole('img', { name: /^82 of 100 backed by evidence/ });
    expect(score.textContent).toBe('82of 100');
    expect(score.textContent).not.toContain('90');
  });
});

describe('Scenario: No copy names the candidate with a gendered pronoun', () => {
  it('no copy names the candidate with a gendered pronoun', () => {
    show(
      <>
        <GlanceSummary row={priya} rows={rows} name="Priya Nair" cvFacts={null} actions={null} />
        <GlanceWhy skills={priyaSkills} />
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
    summary.getByRole('img', { name: /^0 of 100 backed by evidence/ });
    summary.getByText('Needs evidence');
    summary.getByText('Too little is inspected to tell yet. Request evidence from Priya Nair.');
    // The Kpi: its label, then "Not yet available" in place of a figure.
    expect(summary.getByText('confirmed by a second source').parentElement?.textContent).toContain('Not yet available');
  });
});

function CompareMenu({ rows: shown, personId }: { rows: CandidateRow[]; personId: string }) {
  const item = compareItem(useTranslations('evidenceProfile.simple'), shown, personId, 'j-1');
  return item && <Menu trigger={<button type="button">More</button>} items={[item]} />;
}

describe('"Compare with #2 and #3"', () => {
  it('opens the compare page with the candidate and the next two, by opaque ids', async () => {
    show(<CompareMenu rows={rows} personId="p-1" />);
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    const link = screen.getByRole('menuitem', { name: 'Compare with #2 and #3' });
    expect(link.getAttribute('href')).toBe('/app/jobs/j-1/compare?ids=p-1,p-2,p-3');
  });

  it('with one other assessed candidate, compares with that one', async () => {
    show(<CompareMenu rows={rows.slice(0, 2)} personId="p-2" />);
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    screen.getByRole('menuitem', { name: 'Compare with #1' });
  });
});

// AIV-P1-466 (QA C7): once a request was sent and waits for the candidate, At a glance says so and stops asking again.
describe('Scenario: The profile shows a request is waiting', () => {
  // SAFETY: mutation check: ignored `requestedAt` in the summary line -> this test failed ("Request evidence from" stayed)
  it('"Evidence requested 12 Dec. Waiting for Fatima." and Request evidence is not the primary button', () => {
    const cvOnly = row('Fatima Al Hammadi', 21, 0, null);
    show(
      <GlanceSummary
        row={cvOnly}
        rows={[...rows.slice(1), cvOnly]}
        name="Fatima Al Hammadi"
        cvFacts={null}
        requestedAt="2026-12-12T06:00:00.000Z"
        actions={<GlanceActions invite={null} shortlist={null} requestEvidence={() => {}} nothingBacked={false} />}
      />,
    );
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    summary.getByText('Evidence requested 12 Dec. Waiting for Fatima.');
    expect(summary.queryByText(/Request evidence from Fatima/)).toBeNull();
    expect(summary.getByRole('button', { name: 'Request evidence' }).className).not.toContain('text-on-action');
  });
});

// AIV-P2-165 (dev check): the headline follows the request's chip, never asking again while an answer waits.
const cvOnly = (name: string) => row(name, 21, 0, null);
const summaryOf = (
  name: string,
  over: { requestedAt?: string; requestState: 'answered' | 'notDelivered'; requestFailure?: 'bounced' },
) => {
  const person = cvOnly(name);
  show(
    <GlanceSummary
      row={person}
      rows={[...rows.slice(1), person]}
      name={name}
      cvFacts={null}
      {...over}
      actions={<GlanceActions invite={null} shortlist={null} requestEvidence={() => {}} nothingBacked={false} />}
    />,
  );
  return within(screen.getByRole('region', { name: 'At a glance' }));
};
describe('Scenario: The headline says what the open request needs next', () => {
  // SAFETY: mutation check: dropped the `answered` branch of the summary line -> this test failed ("Request evidence from" stayed)
  it('answered: "Fatima answered your evidence request. Review the answers." with a link to them, and no ask to request again', () => {
    const summary = summaryOf('Fatima Al Hammadi', { requestState: 'answered' });
    expect(summary.getByText(/^Fatima answered your evidence request\./).textContent).toBe(
      'Fatima answered your evidence request. Review the answers.',
    );
    expect(summary.getByRole('link', { name: 'Review the answers' }).getAttribute('href')).toBe('#answers');
    expect(summary.queryByText(/Request evidence from/)).toBeNull();
    expect(summary.getByText(/answered your evidence request/).textContent).not.toMatch(PRONOUNS);
  });

  // AIV-P1-783 (F96): Candidates reads the same `nextAction`, so both say it for a strong match too.
  it('answered, on a strong match: the answers come before "Interview Priya"', () => {
    const strong = row('Priya Nair', 1, 86, 80);
    show(
      <GlanceSummary
        row={strong}
        rows={[strong]}
        name="Priya Nair"
        cvFacts={null}
        requestState="answered"
        actions={null}
      />,
    );
    screen.getByText(/^Priya answered your evidence request\./);
    expect(screen.queryByText(/^Interview Priya/)).toBeNull();
  });

  // AIV-P1-783 (F95).
  it('something they cannot share: the line sends it to the interview and never asks again', () => {
    const person = cvOnly('Sara Al Qahtani');
    show(<GlanceSummary row={person} rows={[person]} name="Sara Al Qahtani" cvFacts={null} notShared actions={null} />);
    screen.getByText('Sara cannot share some of the evidence. Ask about it in the interview.');
    expect(screen.queryByText(/Request evidence from/)).toBeNull();
  });

  // SAFETY: mutation check: dropped the `notDelivered` branch of the summary line -> this test failed ("Waiting for Priya" stayed)
  it('not delivered: the headline agrees with the chip, not "Waiting for Priya"', () => {
    const summary = summaryOf('Priya Nair', { requestState: 'notDelivered', requestedAt: '2026-12-11T06:00:00.000Z' });
    summary.getByText(
      'The evidence request to Priya may not have arrived. Check the address and send again. Sending again may give Priya two copies.',
    );
    expect(summary.queryByText(/Waiting for Priya|Request evidence from/)).toBeNull();
  });

  it('bounced: the headline says it was not delivered, with no word of two copies', () => {
    const summary = summaryOf('Priya Nair', { requestState: 'notDelivered', requestFailure: 'bounced' });
    summary.getByText('The evidence request to Priya was not delivered. Check the address and send again.');
    expect(summary.queryByText(/two copies/)).toBeNull();
  });

  it('nothing to score: the answered line stands in the card in place of "no evidence"', () => {
    const empty: CandidateRow = { ...cvOnly('Fatima Al Hammadi'), score: null, noEvidence: true };
    show(
      <GlanceSummary
        row={empty}
        rows={[empty]}
        name="Fatima Al Hammadi"
        cvFacts={null}
        requestState="answered"
        actions={null}
      />,
    );
    screen.getByRole('link', { name: 'Review the answers' });
  });
});

// AIV-P2-164 (B10): someone held leads with "Assess fully"; "Choose for interview" stays, secondary.
describe("Scenario: Assess fully is the held profile's primary action", () => {
  // mutation check: kept `invite` primary when `assess` is given -> this test failed (two primary buttons)
  it('makes "Assess fully" the one primary button, first, and "Choose for interview" secondary', () => {
    show(<GlanceActions assess={() => {}} invite={() => {}} shortlist={null} requestEvidence={() => {}} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Assess fully', 'Choose for interview', 'Request evidence']);
    expect(buttons.filter((b) => b.className.includes('text-on-action')).map((b) => b.textContent)).toEqual([
      'Assess fully',
    ]);
  });
});

// AIV-P1-784, F124.
describe('Scenario: A recommended round leads to the next one', () => {
  const offer = { interviewId: 'i-1', after: 1, round: 2, name: null };

  // SAFETY: mutation check: ignored `nextRound` in the summary line -> this test failed ("Request evidence from Huda …")
  it('the headline says so, not "Request evidence", and "Plan Round 2" is the one primary button', () => {
    const huda = row('Huda Al Mansoori', 0, 0, null);
    show(
      <GlanceSummary
        row={huda}
        rows={[huda]}
        name="Huda Al Mansoori"
        cvFacts={null}
        nextRound={offer}
        actions={
          <GlanceActions
            planNext={<button type="button">Plan Round 2</button>}
            invite={null}
            shortlist={null}
            requestEvidence={() => {}}
            nothingBacked
          />
        }
      />,
    );
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    summary.getByText('Huda Al Mansoori was recommended after Round 1. Plan Round 2 next.');
    expect(summary.queryByText(/Request evidence from/)).toBeNull();
    const buttons = summary.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Plan Round 2', 'Request evidence']);
    expect(buttons[1]?.className.includes('text-on-action')).toBe(false);
  });
});

const held = (round: number, status: 'completed' | 'to_schedule'): CandidateRow => ({
  ...row('Huda Al Mansoori', 0, 0, null),
  interview: { id: 'i-1', round, roundName: null, status, scheduledAt: null, today: false },
});
const headline = (person: CandidateRow, mayAsk: boolean) => {
  cleanup();
  show(
    <GlanceSummary
      row={person}
      rows={[person]}
      name="Huda Al Mansoori"
      cvFacts={null}
      mayAsk={mayAsk}
      actions={null}
    />,
  );
  return within(screen.getByRole('region', { name: 'At a glance' }));
};

describe('Scenario: the headline after a round, for everyone (AIV-P1-784)', () => {
  it('once Round 2 is planned she goes on to it, and evidence is not asked for again', () => {
    headline(held(2, 'to_schedule'), true).getByText('Huda Al Mansoori goes on to Round 2.');
  });

  it('a hiring owner or an interviewer, who sends no request, is not told to', () => {
    headline(held(1, 'completed'), false).getByText('Huda Al Mansoori has completed Round 1.');
    // A recruiter, with no recommendation to act on, still is: the gap is theirs to close.
    headline(held(1, 'completed'), true).getByText(/Request evidence from Huda Al Mansoori/);
  });
});

describe('Scenario: A recorded decision is the headline (AIV-P1-689)', () => {
  // mutation check: ignored `hired` in the summary line -> this test failed ("was advanced to the next round" stayed)
  it('says a hired person is hired, with no suggestion beside it', () => {
    const hired: CandidateRow = { ...row('Huda Al Mansoori', 30, 5, null), stage: 'round2_shortlist' };
    show(<GlanceSummary row={hired} rows={[hired]} name="Huda Al Mansoori" hired cvFacts={null} actions={null} />);
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    summary.getByText('Huda Al Mansoori was hired for this job.');
    summary.getByText('Hired');
    expect(summary.queryByText(/Needs evidence|Needs more evidence|Top pick|advanced/)).toBeNull();
    cleanup();
    const unscored = { ...hired, score: null, noEvidence: true as const };
    show(
      <GlanceSummary row={unscored} rows={[unscored]} name="Huda Al Mansoori" hired cvFacts={null} actions={null} />,
    );
    screen.getByText('Huda Al Mansoori was hired for this job.');
  });

  // SAFETY: mutation check: ignored `decided` in the summary line -> this test failed ("Evidence requested" stayed)
  it('says the person was advanced, not that a request is waited on', () => {
    const advanced: CandidateRow = { ...row('Fatima Al Hammadi', 21, 0, null), stage: 'round2_shortlist' };
    show(
      <GlanceSummary
        row={advanced}
        rows={[...rows.slice(1), advanced]}
        name="Fatima Al Hammadi"
        cvFacts={null}
        requestedAt="2026-12-12T06:00:00.000Z"
        actions={null}
      />,
    );
    const summary = within(screen.getByRole('region', { name: 'At a glance' }));
    summary.getByText('Fatima Al Hammadi was advanced to the next round, by a recorded decision.');
    expect(summary.queryByText(/Waiting for Fatima|Request evidence from/)).toBeNull();
  });
});
