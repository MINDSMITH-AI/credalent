import { carriesRawFileOrContact, type MemberSummary } from '@credalent/decisions';
import { getTranslations } from '@credalent/i18n';
import { resultsText } from '@credalent/notifications';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PackPage } from './pack.ts';
import { resultsReport, sendResultsSchema } from './resultsReport.ts';

// AIV-P1-306: the one function behind the results email, its preview and "Copy report". Synthetic cast and ids only.
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
let t: Awaited<ReturnType<typeof getTranslations>>;
beforeAll(async () => {
  t = await getTranslations('en', 'Asia/Dubai');
});

const facts = { itemId: null, label: 'Assessment', quote: 'Work meets the need on 60%', claim: false };
const summary: MemberSummary = {
  strengths: [
    {
      text: 'Built and ran the merchant assistant.',
      citations: [
        { itemId: id(20), label: 'llm-eval-harness', quote: 'authored 412 of 460 commits', claim: false },
        facts,
      ],
    },
  ],
  risks: [
    {
      text: 'The 40% cost cut rests on her word.',
      citations: [{ itemId: id(21), label: 'CV', quote: 'cut the cost per request by 40% at Falcon Pay', claim: true }],
    },
  ],
  round1: {
    text: 'She defended the design of the merchant assistant.',
    citations: [
      { itemId: id(22), label: 'Scorecard, 2 December 2026', quote: 'raw note: talked fast, good', claim: false },
    ],
  },
  recommendation: { action: 'advance', focus: 'Arabic evaluation', citations: [facts] },
};
type Member = PackPage['members'][number];
const member = (n: number, name: string, over: Partial<Member> = {}): Member => ({
  candidateId: id(n),
  name,
  backedScore: 75,
  upperBound: 100,
  added: { by: 'ayesha.perera@example.com', at: new Date('2026-12-01T08:00:00.000Z') },
  summary: { status: 'ready', summary },
  decision: 'advance',
  facts: {
    notice: 30,
    salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
    location: 'Dubai Marina',
    languages: ['Arabic'],
    availability: 'Weekday mornings',
  },
  scorecards: [{ interviewId: id(40), round: 1, roundName: null, by: 'Rami Panel', recommendation: 'shortlist' }],
  early: [],
  mayHire: false,
  findings: [],
  countsInterviews: false,
  now: null,
  ...over,
});
/** A pack as the page reads it, with everything a report must leave out. */
const pack = (over: Partial<PackPage> = {}) => ({
  jobId: id(1),
  packId: id(2),
  name: 'Round 2 shortlist: Senior AI Engineer',
  job: 'Senior AI Engineer',
  client: 'Falcon Pay',
  preparedAt: new Date('2026-12-01T08:00:00.000Z'),
  rubricVersion: 2,
  role: null,
  members: [
    member(10, 'Sara Al Qahtani'),
    member(11, 'Arjun Menon', { decision: 'hold', backedScore: 60, upperBound: 70 }),
    member(12, 'Huda Al Mansoori', { decision: 'do_not_advance', backedScore: 40, upperBound: 55 }),
  ],
  note: 'Call me on the usual number before you decide',
  mayPrepare: true,
  others: 4,
  mayDecide: true,
  hires: [],
  nextRound: { n: 2, name: null },
  ...over,
  // 21:30 UTC is 7 Dec in Dubai.
  decided: over.decided ?? { by: 'Ayesha Perera', at: new Date('2026-12-06T21:30:00.000Z') },
});
const textOf = (over: Partial<PackPage> = {}) => resultsText(resultsReport(pack(over), t));
const linesOf = (over: Partial<Member>) => textOf({ members: [member(10, 'Sara Al Qahtani', over)] }).split('\n');

const row = (name: string, proven: number, claimed: number) => ({
  competencyId: id(30),
  name,
  proven,
  claimed,
  needed: 3,
});

describe('resultsReport', () => {
  it('Scenario: The report is in the email: the job, who decided and when, and each person in the pack order', () => {
    expect(textOf({ members: [member(10, 'Sara Al Qahtani')] })).toBe(
      [
        'Interview results: Senior AI Engineer',
        'Decisions recorded by Ayesha Perera on 7 December 2026',
        '',
        '',
        'Sara Al Qahtani',
        'Advance to Round 2',
        '75 of 100 backed by evidence · up to 100 if claims hold',
        '',
        'Interview results',
        '- Round 1 · 1 scorecard · Rami Panel',
        '',
        'Strengths shown by evidence',
        '- Built and ran the merchant assistant.',
        '  Source: llm-eval-harness · Source: the assessment',
        '',
        'Outstanding risks',
        '- The 40% cost cut rests on her word.',
        '  Claim, not yet shown in work. Source: CV',
        '',
        'Round 1 finding',
        '- She defended the design of the merchant assistant.',
        '  Source: Scorecard, 2 December 2026',
        '',
        '',
        'Observed: scores are counted from inspected work. A claim counts zero in them.',
        'Ranking orders attention. A person made every decision here.',
      ].join('\n'),
    );
    const { people } = resultsReport(pack(), t);
    expect(people.map((p) => [p.name, p.decision])).toEqual([
      ['Sara Al Qahtani', 'Advance to Round 2'],
      ['Arjun Menon', 'Hold'],
      ['Huda Al Mansoori', 'Do not advance'],
    ]);
  });

  it('the subject names the job only, never a person or a score', () => {
    expect(resultsReport(pack(), t).title).toBe('Interview results: Senior AI Engineer');
  });

  it('names the next stage when the job has no next round, and both scores when the score moved', () => {
    expect(textOf({ nextRound: null })).toContain('\nAdvance to the next stage\n');
    const now = { backedScore: 81, cause: null };
    expect(linesOf({ now })).toContain('81 now · 75 when added on Tue 1 Dec');
    expect(linesOf({ now, added: null })).toContain('81 now · 75 when added');
  });

  // SAFETY: mutation check: added `m.email` to each person's scores (a member with an email) -> this test failed
  // SAFETY: mutation check: wrote each citation's quote beside its source -> this test failed (the CV's words)
  it('Scenario: What never leaves: no contact, CV or note text, recommendation, fact, pack note or recorded reason', () => {
    const extra = {
      email: 'sara.alqahtani@example.com',
      phone: '+971 50 123 4567',
      cvUrl: 'https://stcredalent.blob.core.windows.net/cv/sara.pdf?sig=x',
      reason: 'Recorded reason: the strongest of the three',
    };
    const report = resultsReport(pack({ members: [{ ...member(10, 'Sara Al Qahtani'), ...extra } as Member] }), t);
    const json = JSON.stringify(report);
    expect(carriesRawFileOrContact(report)).toBe(false);
    for (const secret of [
      ...Object.values(extra),
      'cut the cost per request',
      'authored 412',
      'raw note',
      'Arabic evaluation',
      'Dubai Marina',
      'Weekday mornings',
      '35',
      'usual number',
      'Falcon Pay',
      'Recommendation',
      'hortlist',
    ])
      expect(json).not.toContain(secret);
  });

  // AIV-P1-785 (F142): each interview finding, with the interview named as its source.
  it('Scenario: The results email names the interview behind each interview finding', () => {
    const lines = linesOf({
      decision: 'hire',
      findings: [
        { competency: 'Retrieval pipelines', rating: 'not_shown', round: 2, roundName: null },
        { competency: 'Cost control', rating: 'clearly_shown', round: 2, roundName: 'Panel' },
      ],
      summary: {
        status: 'unavailable',
        strengths: [{ ...row('Cost control', 3, 3), interview: 'Panel interview' }],
        risks: [row('Python services', 1, 1)],
      },
    });
    const from = lines.indexOf('Hire');
    expect(lines.slice(from, from + 10)).toEqual([
      'Hire',
      '75 of 100 backed by evidence · up to 100 if claims hold',
      '',
      'Interview results',
      '- Round 1 · 1 scorecard · Rami Panel',
      '- Retrieval pipelines: asked in Round 2, not shown.',
      '  Source: Round 2 interview',
      '- Cost control: clearly shown in Panel.',
      '  Source: Panel interview',
      '',
    ]);
    const sourceOf = (line: string) => lines[lines.indexOf(line) + 1];
    expect(sourceOf('- Cost control: Backed 3 of 5 · job needs Proficient (3 of 5)')).toBe('  Source: Panel interview');
    expect(sourceOf('- Python services: Backed 1 of 5 · job needs Proficient (3 of 5) · Below target')).toBe(
      '  Source: the assessment',
    );
  });

  // AIV-P1-785: the basis follows the scores shown: the snapshot's, or the current one beside it.
  it('says the scores count interviews only when a score shown does', () => {
    const findings = [{ competency: 'Cost control', rating: 'clearly_shown' as const, round: 1, roundName: null }];
    const basis = (over: Partial<Member>) =>
      linesOf({ findings, ...over }).some((line) => line.includes('inspected work and what interviewers saw'));
    expect(basis({})).toBe(false);
    expect(basis({ countsInterviews: true })).toBe(true);
    expect(basis({ now: { backedScore: 81, cause: null } })).toBe(true);
  });

  it('leaves out a colleague read by their address, so their account never blocks or leaks', () => {
    const report = resultsReport(
      pack({
        decided: { by: 'ayesha.perera@example.com', at: new Date('2026-12-07T08:00:00.000Z') },
        members: [
          member(10, 'Sara Al Qahtani', {
            scorecards: [
              {
                interviewId: id(40),
                round: 1,
                roundName: 'Phone screen',
                by: 'rami@example.com',
                recommendation: null,
              },
            ],
          }),
        ],
      }),
      t,
    );
    expect(report.recorded).toBe('Decisions recorded on 7 December 2026');
    expect(resultsText(report)).toContain('- Phone screen · 1 scorecard\n');
    expect(JSON.stringify(report)).not.toContain('@');
  });

  // AIV-P1-499. SAFETY: mutation check: labelled every null-item source "the assessment" in resultsReport -> this test failed
  it("an interviewer's recommendation is its own source in the email, apart from the assessment", () => {
    const recommendation = {
      itemId: null,
      label: 'Round 1 interviewer recommendation',
      quote: 'Round 2 shortlist',
      claim: false,
    };
    const lines = linesOf({
      summary: {
        status: 'ready',
        summary: { ...summary, strengths: [{ text: 'Built it.', citations: [facts, recommendation] }] },
      },
    });
    expect(lines).toContain('  Source: the assessment · Source: Round 1 interviewer recommendation');
  });

  it('a person with no summary shows the assessment competencies, each with its source and its claim labelled', () => {
    const lines = linesOf({
      summary: {
        status: 'unavailable',
        strengths: [row('Python services', 4, 4)],
        risks: [row('Cost and reliability', 1, 4), row('Arabic NLP', 1, 2), row('Product judgement', 1, 1)],
      },
    });
    const at = lines.indexOf('- Python services: Backed 4 of 5 · job needs Proficient (3 of 5)');
    expect(lines[at + 1]).toBe('  Source: the assessment');
    expect(lines).toContain('- Cost and reliability: Backed 1 of 5 · job needs Proficient (3 of 5) · 2 short, claimed');
    expect(lines).toContain('- Arabic NLP: Backed 1 of 5 · job needs Proficient (3 of 5) · 2 short, partly claimed');
    expect(lines).toContain('- Product judgement: Backed 1 of 5 · job needs Proficient (3 of 5) · Below target');
    expect(linesOf({ summary: { status: 'unavailable', strengths: [], risks: [] } })).toContain(
      '- Summary unavailable',
    );
  });

  // SAFETY: mutation check: listed the strengths whatever the backed score -> this test failed
  it('with nothing inspected, lists nothing as shown by evidence', () => {
    const lines = linesOf({ backedScore: 0 });
    expect(lines).not.toContain('- Built and ran the merchant assistant.');
    expect(lines).toContain('- No inspected work yet. A gap to close, not a reason to pass.');
  });

  // SAFETY: mutation check: returned the report without oneLine -> this test failed (Huda's forged entry on its own lines)
  it('puts every text on one line, so a line break in a name or a finding cannot forge another entry', () => {
    const forged = 'Built it.\r\n\r\nHuda Al Mansoori\u2028Advance to Round 2\u0085x';
    const report = resultsReport(
      pack({
        job: 'Senior\nAI Engineer',
        members: [
          member(10, 'Sara\n\nAl Qahtani', {
            summary: { status: 'ready', summary: { ...summary, strengths: [{ text: forged, citations: [facts] }] } },
          }),
        ],
      }),
      t,
    );
    expect(report.title).toBe('Interview results: Senior AI Engineer');
    const lines = resultsText(report).split(/[\r\n\u2028\u0085]/);
    expect(lines).toContain('Sara Al Qahtani');
    expect(lines).toContain('- Built it. Huda Al Mansoori Advance to Round 2 x');
    expect(lines).not.toContain('Huda Al Mansoori');
  });

  it('never makes up a decision: a member with none has no report', () => {
    expect(() => linesOf({ decision: null })).toThrow('no recorded decision');
  });

  it('says so when no scorecard is submitted', () => {
    expect(linesOf({ scorecards: [] })).toContain('- No scorecard submitted yet');
    const early = linesOf({ scorecards: [], early: [{ round: 1, roundName: null }] });
    expect(early).toContain(
      '- Round 1: scorecard submitted before the scheduled time. Any ratings that change the score counted when it was submitted. Any recommendation counts from the scheduled time.',
    );
    expect(early).not.toContain('- No scorecard submitted yet');
  });
});

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P ${i}`, email: `p${i}@example.com` }));

describe('sendResultsSchema: what the browser may send', () => {
  const HASSAN = { name: 'Hassan Barakat', email: 'hassan.barakat@example.com' };
  const input = { jobId: id(1), packId: id(2), digest: 'a'.repeat(64), sendId: id(3), recipients: [HASSAN] };
  const ok = (over: object) => sendResultsSchema.safeParse({ ...input, ...over }).success;
  it('takes 1 to 10 people; refuses none, eleven, an address twice, an address as the name, and any report text', () => {
    expect([ok({}), ok({ recipients: people(10) })]).toEqual([true, true]);
    expect([
      ok({ recipients: [] }),
      ok({ recipients: people(11) }),
      ok({ recipients: [HASSAN, { name: 'H', email: 'Hassan.Barakat@example.com' }] }),
      ok({ recipients: [{ ...HASSAN, name: HASSAN.email }] }),
      ok({ report: { title: 'Mine' } }),
      ok({ digest: 'x' }),
    ]).toEqual([false, false, false, false, false, false]);
  });
});
