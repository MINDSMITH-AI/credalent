import type { JobTrailEntry } from '@credalent/audit';
import { defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { auditCsv, auditFileName, type Trail } from './auditCsv.ts';

// AIV-P2-133. Synthetic cast (docs/00-product/personas.md); ids opaque.
const t = await getTranslations('en', defaultTimeZone);
const JOB = '0190d4a2-0000-7000-8000-00000000000b';
const ENTRY = '0190d4a2-0000-7000-8000-0000000000e1';
const AT = new Date('2026-12-06T10:15:00.000Z');

const entry = (over: Partial<JobTrailEntry>): JobTrailEntry => ({
  id: ENTRY,
  workspaceId: 'w1',
  occurredAt: new Date('2026-11-18T09:30:00.000Z'),
  actor: { type: 'user', id: 'ayesha' },
  action: 'decision.recorded',
  subject: { type: 'candidate', id: 'arjun' },
  note: 'Advance: strongest evidence on evaluation',
  before: null,
  after: { jobId: JOB, decision: 'advance' },
  correlationId: null,
  ...over,
});
const csv = (entries: JobTrailEntry[], over: Partial<Trail> = {}) =>
  auditCsv(t, {
    jobId: JOB,
    exportedAt: AT,
    exportedBy: 'ayesha',
    entries,
    members: new Map([['ayesha', 'Ayesha Perera']]),
    people: new Map([['arjun', 'Arjun Menon']]),
    applicants: new Map([['application-1', 'arjun']]),
    ...over,
  });

/** A minimal RFC 4180 reader, so the quoting is checked by what a spreadsheet would read back. */
const parse = (text: string) =>
  text
    .split(/\r\n(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .filter(Boolean)
    .map((row) => [...row.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((m) => (m[1] ?? '').replaceAll('""', '"')));
/** The entry rows: after the header and the line saying what the file is. */
const rows = (entries: JobTrailEntry[], over?: Partial<Trail>) => parse(csv(entries, over)).slice(2);
const reasonOf = (over: Partial<JobTrailEntry>) => rows([entry(over)])[0]?.[5];
const madeBy = (actor: JobTrailEntry['actor']) => rows([entry({ actor })])[0]?.slice(2, 4);

const HEADER = ['Time (UTC)', 'Action', 'Made by', 'Actor type', 'About', 'Reason', 'Change', 'Entry id'];
const INTRO = `Audit trail for job ${JOB}, exported 2026-12-06 10:15:00 UTC by Ayesha Perera. Credalent records every change. Nobody is rejected without a person's decision.`;

describe('auditCsv', () => {
  it.each<[Partial<JobTrailEntry>, string, string, string, string]>([
    [
      {
        action: 'rubric.approved',
        subject: { type: 'rubric_version', id: 'v2' },
        after: { status: 'approved', jobId: JOB, version: 2 },
      },
      'Scoring guide approved',
      'Scoring guide v2',
      'Matches the job description we agreed with Hassan',
      'Version 2 approved',
    ],
    [
      {
        action: 'score.changed',
        before: { resultId: 'r1', backedScore: 41 },
        after: { resultId: 'r2', backedScore: 55, rating: 'clearly_shown' },
      },
      'Score changed',
      'Arjun Menon',
      'Clearly shown in Round 1 on Retrieval',
      'Evidence score 41 to 55. Interview rating: Clearly shown',
    ],
    [{}, 'Decision recorded', 'Arjun Menon', 'Advance: strongest evidence on evaluation', 'Advance'],
    [{ action: 'hire.recorded', after: { jobId: JOB } }, 'Hire recorded', 'Arjun Menon', 'Offer accepted', 'Hired'],
    [
      {
        action: 'application.stage_changed',
        subject: { type: 'application', id: 'application-1' },
        before: { stage: 'interview' },
        after: { stage: 'round2_shortlist', jobId: JOB },
      },
      'Candidate stage changed',
      'Arjun Menon',
      'Decision recorded in Round 2 shortlist',
      'Chosen for interview to Round 2 shortlist',
    ],
    [
      {
        action: 'job.stage_changed',
        subject: { type: 'job', id: JOB },
        before: { stage: 'round_1' },
        after: { stage: 'decision' },
      },
      'Job stage changed',
      'Job',
      'Interviews finished',
      'Round 1 interviews to Decision',
    ],
    [
      {
        action: 'job.closed',
        subject: { type: 'job', id: JOB },
        before: { stage: 'decision' },
        after: { stage: 'closed' },
      },
      'Job closed',
      'Job',
      'Closed after the hire',
      'Decision to Closed',
    ],
    [
      {
        action: 'job.reopened',
        subject: { type: 'job', id: JOB },
        before: { stage: 'closed' },
        after: { stage: 'decision' },
      },
      'Job reopened',
      'Job',
      'Offer declined',
      'Closed to Decision',
    ],
  ])('Scenario: Each audited action appears with who, when and why: %j', (over, words, about, note, change) => {
    expect(rows([entry({ ...over, note })])).toEqual([
      ['2026-11-18T09:30:00.000Z', words, 'Ayesha Perera', 'user', about, note, change, ENTRY],
    ]);
  });

  it('Scenario: A job with nothing audited yet: the header and the first line only', () => {
    expect(parse(csv([]))).toEqual([HEADER, [INTRO]]);
  });

  it('Scenario: A row with no reason says so, an approval with why', () => {
    expect(reasonOf({ action: 'rubric.approved', note: null })).toBe(
      'No reason recorded (approved before a reason was required)',
    );
    expect(reasonOf({ action: 'job.stage_changed', note: null })).toBe('No reason recorded');
    expect(reasonOf({ note: '  ' })).toBe('No reason recorded');
  });

  // SAFETY: mutation check: dropped the apostrophe from `cell` -> every case of this test failed; dropped "\n" from its pattern -> the new line case failed
  it.each(['=HYPERLINK("https://x.example","open")', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', '\n=1'])(
    'Scenario: A cell cannot run as a formula: %j',
    (text) => {
      expect(rows([entry({ note: text })])[0]?.[5]).toBe(`'${text}`);
      expect(rows([entry({})], { people: new Map([['arjun', text]]) })[0]?.[4]).toBe(`'${text}`);
    },
  );

  it('commas, quotes and new lines in a reason stay one cell', () => {
    const note = 'Strong, "very" clear\r\nand tested\non two jobs';
    expect(rows([entry({ note }), entry({})]).map((r) => [r.length, r[5]])).toEqual([
      [8, note],
      [8, 'Advance: strongest evidence on evaluation'],
    ]);
  });

  it('names the system, a candidate, a client and an operator without an id, and a member with no name by theirs', () => {
    expect(madeBy({ type: 'system' })).toEqual(['Credalent (system)', 'system']);
    expect(madeBy({ type: 'candidate', id: 'x' })).toEqual(['Candidate', 'candidate']);
    expect(madeBy({ type: 'client', id: 'x' })).toEqual(['Client', 'client']);
    expect(madeBy({ type: 'operator', id: 'x' })).toEqual(['Credalent operator', 'operator']);
    expect(madeBy({ type: 'user', id: 'u9' })).toEqual(['Member with no name (u9)', 'user']);
  });

  it('a first assessment has no score before it', () => {
    expect(rows([entry({ action: 'score.changed', after: { resultId: 'r1', backedScore: 41 } })])[0]?.[6]).toBe(
      'Evidence score 41, first assessment',
    );
  });

  it('keeps the row of a candidate not on record and of a value the app has no word for', () => {
    const [gone, old] = rows([
      entry({ subject: { type: 'candidate', id: 'c9' } }),
      entry({
        action: 'application.stage_changed',
        subject: { type: 'application', id: 'a9' },
        before: { stage: 'screening' },
        after: { stage: 'interview' },
      }),
    ]);
    expect(gone?.[4]).toBe('Candidate not on record (c9)');
    expect([old?.[4], old?.[6]]).toEqual(['Candidate not on record (a9)', 'screening to Chosen for interview']);
  });
});

it('the file name holds the job id and the UTC day only', () => {
  expect(auditFileName(JOB, AT)).toBe(`audit-${JOB}-2026-12-06.csv`);
});
