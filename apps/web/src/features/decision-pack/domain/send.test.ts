import { carriesRawFileOrContact } from '@credalent/decisions';
import { describe, expect, it } from 'vitest';
import type { CandidateRow } from '@/features/ranking/domain/ranking.ts';
import {
  answerByChoices,
  atLevel,
  clientStrengths,
  decisionPackOf,
  defaultTicks,
  reusablePackId,
  sendReason,
  shortlistRows,
  sendShortlistSchema,
  simpleViewOf,
  type ShortlistRow,
} from './send.ts';

// AIV-P1-268: "Send the shortlist"'s pure rules: the default ticks, the answer-by days and what the client's page
// carries per person. Synthetic cast only (personas.md, epic #958's mapping).
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const skill = (name: string, weightPercent: number, proven: number, claimed = proven, levelNeeded = 3) => ({
  name,
  weightPercent,
  levelNeeded,
  proven,
  claimed,
  points: 0,
  verifiedLevel: 0,
});

/** A ranked row with the figures Simple mode reads; the rest is what the ranking carries and must not leak. */
const row = (n: number, name: string, backedScore: number, verifiedScore: number | null): CandidateRow =>
  ({
    id: id(100 + n),
    personId: id(n),
    name,
    stage: 'shortlisted',
    fileName: 'priya-nair-cv.pdf',
    score: {
      rank: n,
      backedScore,
      upperBound: backedScore + 10,
      verifiedScore,
      skills: [skill('Automated test suites', 40, 4), skill('CI test runs', 30, 3), skill('Test data', 30, 1, 4)],
    },
  }) as unknown as CandidateRow;

const rows = shortlistRows([
  row(1, 'Priya Nair', 82, 59),
  row(2, 'Daniel Novak', 75, 42),
  row(3, 'Hessa Al Mazrouei', 75, 39),
  row(4, 'Fatima Al Hammadi', 75, 0),
]);

describe('Feature: Send the shortlist to the client in Simple mode, its rules', () => {
  it('ticks everyone suggested "Interview" by default, and no one else', () => {
    expect(rows.map((r) => r.suggestion)).toEqual(['interview', 'interview', 'interview', 'verifyFirst']);
    expect(defaultTicks(rows)).toEqual([id(1), id(2), id(3)]);
  });

  it('with no one in the Interview bucket, nobody is ticked', () => {
    expect(defaultTicks(rows.slice(3))).toEqual([]);
  });

  it('counts skills at the level only when proven there: a claim counts zero', () => {
    expect(atLevel([skill('A', 50, 3), skill('B', 30, 2, 5), skill('C', 20, 4)])).toEqual({ met: 2, of: 3 });
  });

  it('offers 2, 3 and 5 working days ahead in the workspace time zone: Tue 8, Wed 9 and Fri 11 Dec from Sat 5 Dec', () => {
    // Saturday 5 December 2026, 11:20 in Asia/Dubai.
    expect(answerByChoices(new Date('2026-12-05T07:20:00.000Z'), 'Asia/Dubai')).toEqual([
      '2026-12-08',
      '2026-12-09',
      '2026-12-11',
    ]);
    // 22:30 UTC on Thursday is already Friday in Dubai: the days count from Friday.
    expect(answerByChoices(new Date('2026-12-03T22:30:00.000Z'), 'Asia/Dubai')).toEqual([
      '2026-12-08',
      '2026-12-09',
      '2026-12-11',
    ]);
  });

  // SAFETY: mutation check: added `email: 'priya.nair@example.com'` to each member in simpleViewOf -> this test failed
  it("the client's snapshot carries each person's figures and nothing else: no contact, stage or file", () => {
    const view = simpleViewOf(
      { client: 'Falcon Pay', answerBy: '2026-12-08', recruiter: 'Layla Haddad', applicants: 21, location: 'Dubai' },
      rows.slice(0, 1),
    );
    expect(view).toEqual({
      client: 'Falcon Pay',
      answerBy: '2026-12-08',
      recruiter: 'Layla Haddad',
      applicants: 21,
      location: 'Dubai',
      members: [
        {
          candidateId: id(1),
          name: 'Priya Nair',
          match: 82,
          verified: 72,
          atLevel: { met: 2, of: 3 },
          strengths: [
            { name: 'Automated test suites', source: 'proven' },
            { name: 'CI test runs', source: 'proven' },
          ],
          gap: 'Test data',
          interview: false,
        },
      ],
    });
    expect(carriesRawFileOrContact({ members: [], simple: view })).toBe(false);
  });

  // SAFETY: mutation check: returned `strengths(skills)` from clientStrengths -> this test failed ("proven" for the scorecard)
  it('AIV-P1-471: a level an interviewer\'s rating sets reads "shown in interview", never "inspected"', () => {
    const skills = [
      { ...skill('Automated test suites', 40, 4), interview: true as const },
      skill('CI test runs', 30, 3),
    ];
    expect(clientStrengths(skills)).toEqual([
      { name: 'Automated test suites', source: 'interview' },
      { name: 'CI test runs', source: 'proven' },
    ]);
  });

  it('AIV-P1-471: only a ticked person can be recommended, and nobody is by default', () => {
    const input = {
      jobId: id(900),
      candidateIds: [id(1), id(2)],
      recipients: [{ name: 'Huda Al Mansoori', email: 'huda@example.com' }],
      answerBy: '2026-12-08',
      remind: false,
      note: '',
      reason: 'Client review',
    };
    expect(sendShortlistSchema.parse(input).recommended).toEqual([]);
    expect(sendShortlistSchema.safeParse({ ...input, recommended: [id(2)] }).success).toBe(true);
    expect(sendShortlistSchema.safeParse({ ...input, recommended: [id(3)] }).success).toBe(false);
  });
});

const at = (suggestion: ShortlistRow['suggestion']) => ({ candidateId: 'c', suggestion }) as ShortlistRow;

const packOf = (packId: string, candidateIds: string[], over: Partial<{ status: string; shared: boolean }> = {}) => ({
  id: packId,
  status: 'ready',
  shared: false,
  candidateIds,
  ...over,
});

// AIV-P1-477 "Sending reuses the pack I built".
// SAFETY: mutation check: dropped `!p.shared` from reusablePackId -> this test failed (the shared pack was reused)
describe('reusablePackId', () => {
  it('reuses the open, never-shared pack of exactly the ticked people, in any order', () => {
    expect(reusablePackId([packOf('built', ['fatima', 'youssef'])], ['youssef', 'fatima'])).toBe('built');
  });
  it('makes a new pack for other people, a shared pack or a decided one', () => {
    expect(reusablePackId([packOf('built', ['fatima'])], ['fatima', 'youssef'])).toBeNull();
    expect(reusablePackId([packOf('sent', ['fatima'], { shared: true })], ['fatima'])).toBeNull();
    expect(reusablePackId([packOf('done', ['fatima'], { status: 'decided' })], ['fatima'])).toBeNull();
  });
});

describe('sendReason', () => {
  it('AIV-P1-329: no approved guide, then no one at Interview, else nothing in the way', () => {
    expect(sendReason(false, [at('interview')])).toBe('noGuide');
    expect(sendReason(true, [at('verifyFirst')])).toBe('noInterview');
    expect(sendReason(true, [])).toBe('noInterview');
    expect(sendReason(true, [at('interview')])).toBeNull();
  });

  // AIV-P1-477: Karim's Round 1 is done, so "No one is at Interview yet." would be untrue.
  it('Scenario: The Decision panel counts interviewed people', () => {
    expect(sendReason(true, [at('verifyFirst')], 1)).toBe('interviewed');
    expect(sendReason(true, [], 0)).toBe('noInterview');
    // AIV-P1-689: interviewed people already in a pack are never asked to be added again.
    expect(sendReason(true, [], 0, 1)).toBe('inPack');
    expect(sendReason(true, [at('interview')], 1)).toBeNull();
  });
});

describe('decisionPackOf', () => {
  it('AIV-P1-329: the newest decided pack wins over a newer open one; else the newest open one; else none', () => {
    expect(
      decisionPackOf([
        { id: 'new', status: 'ready' },
        { id: 'old', status: 'decided' },
      ]),
    ).toEqual({ id: 'old', decided: true });
    expect(
      decisionPackOf([
        { id: 'new', status: 'ready' },
        { id: 'old', status: 'ready' },
      ]),
    ).toEqual({ id: 'new', decided: false });
    expect(decisionPackOf([])).toBeNull();
  });
});
