import { CLIENT_CHOICES } from '@credalent/decisions';
import { describe, expect, it } from 'vitest';
import {
  clientBrand,
  clientPageOf,
  decidedCount,
  joinIncomplete,
  joinRanges,
  needsText,
  PAGE_CHOICES,
  strongestOf,
  type ClientMember,
} from './client.ts';
import type { ClientView } from './pack.ts';

// AIV-P1-269: the client's page in Simple mode, its pure rules. Synthetic cast only (personas.md, epic #958's mapping).
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const [PRIYA, DANIEL, HESSA] = [id(1), id(2), id(3)];

describe('the answers the page offers', () => {
  it('maps Interview, Not now and Question to the stored choices; Pass is no longer offered but still stored', () => {
    expect(PAGE_CHOICES).toEqual(['interview', 'hold', 'question']);
    for (const choice of PAGE_CHOICES) expect(CLIENT_CHOICES).toContain(choice);
    expect(CLIENT_CHOICES).toContain('pass');
  });

  it('a Question needs its text, and counts as decided only with it', () => {
    const ids = [PRIYA, DANIEL, HESSA];
    const choices = { [PRIYA]: 'interview', [DANIEL]: 'hold', [HESSA]: 'question' };
    expect(needsText(ids, choices, { [HESSA]: '  ' })).toEqual([HESSA]);
    expect(decidedCount(ids, choices, {})).toBe(2);
    expect(decidedCount(ids, choices, { [HESSA]: 'Has she led a payments test plan?' })).toBe(3);
    expect(decidedCount(ids, { [PRIYA]: 'interview' }, {})).toBe(1);
  });
});

const preview = {
  workspace: 'Gulf Talent Partners',
  name: 'Shortlist for Falcon Pay, 5 Dec',
  job: 'QA Automation Engineer',
  preparedAt: new Date('2026-12-05T07:20:00.000Z'),
  preparedFor: 'Huda Client',
  note: 'One click on each tells me who to book.',
  decided: null,
  competencies: [{ competencyId: id(9), name: 'Automated test suites', weightPercent: 100, needed: 3 }],
  counts: { cvsRead: 21, assessed: 21, asOf: new Date('2026-12-05T07:20:00.000Z') },
  accent: 'ink',
  members: [
    {
      candidateId: PRIYA,
      name: 'Priya Nair',
      backedScore: 82,
      upperBound: 90,
      summary: { status: 'preparing' },
      facts: null,
      decision: null,
      levels: [{ competencyId: id(9), name: 'Automated test suites', needed: 3, proven: 4, claimed: 4 }],
      questions: { status: 'not_suggested' },
    },
  ],
} as unknown as ClientView;

describe('clientPageOf', () => {
  it("draws Simple mode's stored figures, the answer-by day and the recruiter", () => {
    const member = {
      candidateId: PRIYA,
      name: 'Priya Nair',
      match: 82,
      verified: 72,
      atLevel: { met: 7, of: 11 },
      strengths: [{ name: 'Automated test suites', source: 'proven' as const }],
      gap: 'Test data',
    };
    const page = clientPageOf({
      ...preview,
      simple: {
        client: 'Falcon Pay',
        answerBy: '2026-12-08',
        recruiter: 'Layla Haddad',
        applicants: 21,
        location: 'Dubai',
        members: [member],
      },
    });
    expect(page).toMatchObject({
      client: 'Falcon Pay',
      answerBy: '2026-12-08',
      recruiter: 'Layla Haddad',
      applicants: 21,
      location: 'Dubai',
      members: [member],
    });
  });

  // SAFETY: mutation check: clientPageOf took `simple.members` as stored -> this test failed (the address reached the page)
  it('carries only the named figures: a contact detail in a stored view never reaches the page', () => {
    const leaked = {
      candidateId: PRIYA,
      name: 'Priya Nair',
      match: 82,
      verified: 72,
      atLevel: { met: 7, of: 11 },
      strengths: [],
      gap: null,
      email: 'priya.nair@example.com',
    };
    const page = clientPageOf({
      ...preview,
      simple: {
        client: null,
        answerBy: null,
        recruiter: 'Layla Haddad',
        applicants: 21,
        location: null,
        members: [leaked],
      },
    });
    expect(JSON.stringify(page)).not.toContain('@');
  });

  it('a link shared before AIV-P1-268: no answer-by day, the backed score as the match, verified not yet available', () => {
    expect(clientPageOf(preview)).toMatchObject({
      answerBy: null,
      recruiter: null,
      applicants: null,
      note: 'One click on each tells me who to book.',
      members: [
        { candidateId: PRIYA, name: 'Priya Nair', match: 82, verified: null, atLevel: { met: 1, of: 1 }, gap: null },
      ],
    });
  });
});

/** One time that suits, as typed (AIV-P1-282). */
const day = (from: string, to: string, date = '2026-12-09') => ({ date, from, to });

describe('joinRanges (AIV-P1-282)', () => {
  it('reads each complete time in the time zone as UTC; an incomplete or backwards one, or not joining, sends none', () => {
    expect(joinRanges({ willJoin: true, times: [day('10:00', '12:00')] }, 'Asia/Dubai')).toEqual([
      { start: '2026-12-09T06:00:00.000Z', end: '2026-12-09T08:00:00.000Z' },
    ]);
    expect(joinRanges({ willJoin: true, times: [day('', '12:00'), day('12:00', '10:00')] }, 'Asia/Dubai')).toEqual([]);
    expect(joinRanges({ willJoin: false, times: [day('10:00', '12:00')] }, 'Asia/Dubai')).toEqual([]);
  });
});

describe('joinIncomplete (AIV-P1-282)', () => {
  it('blocks a time started but not finished, or ending before it starts; an empty row or not joining does not', () => {
    expect(joinIncomplete({ willJoin: true, times: [day('10:00', '')] })).toBe(true);
    expect(joinIncomplete({ willJoin: true, times: [day('12:00', '10:00')] })).toBe(true);
    expect(joinIncomplete({ willJoin: true, times: [day('10:00', '12:00'), day('', '', '')] })).toBe(false);
    expect(joinIncomplete({ willJoin: false, times: [day('10:00', '')] })).toBe(false);
  });
});

const member = (over: Partial<ClientMember>): ClientMember => ({
  candidateId: PRIYA,
  name: 'Priya Nair',
  match: 82,
  verified: 72,
  atLevel: { met: 7, of: 11 },
  strengths: [
    { name: 'CI test runs', source: 'cv' },
    { name: 'Automated test suites', source: 'proven' },
  ],
  gap: null,
  recommended: false,
  ...over,
});
const cited = (claim: boolean, text: string) => ({
  text,
  citations: [{ itemId: id(20), label: 'payments-qa', quote: 'q', claim }],
});
const ready = (...strengths: ReturnType<typeof cited>[]) => ({
  summary: {
    status: 'ready' as const,
    summary: {
      strengths,
      risks: [],
      round1: null,
      recommendation: {
        action: 'advance' as const,
        focus: null,
        citations: [{ itemId: null, label: 'Assessment', quote: 'q', claim: false }],
      },
    },
  },
  facts: null,
  decision: null,
  questions: { status: 'not_suggested' as const },
});

describe('the report (AIV-P1-551)', () => {
  it("clientPageOf takes the pack's snapshot, its claim range and details by named fields only", () => {
    const page = clientPageOf({
      ...preview,
      members: [{ ...preview.members[0], email: 'priya.nair@example.com' } as ClientView['members'][number]],
    });
    expect(page.members[0]).toMatchObject({ match: 82, upTo: 90, detail: { summary: { status: 'preparing' } } });
    expect(page).toMatchObject({ preparedAt: preview.preparedAt, competencies: preview.competencies });
    expect(JSON.stringify(page)).not.toContain('@');
  });

  // SAFETY: mutation check: dropped the `!c.claim` test -> this test failed (the CV statement was the strongest line)
  it('strongestOf: the first statement resting on inspected work, never a claim; else a strength not from the CV', () => {
    expect(strongestOf(member({ detail: ready(cited(true, 'Says so'), cited(false, 'Wrote it')) }))).toEqual({
      kind: 'statement',
      text: 'Wrote it',
    });
    expect(strongestOf(member({ detail: ready(cited(true, 'Says so')) }))).toEqual({
      kind: 'strength',
      strength: { name: 'Automated test suites', source: 'proven' },
    });
    expect(strongestOf(member({ strengths: [{ name: 'CI test runs', source: 'cv' }] }))).toEqual({ kind: 'none' });
  });

  // SAFETY: mutation check: dropped `m.match === 0` -> this test failed (a strength shown with nothing inspected)
  it('strongestOf: nothing inspected names no evidence', () => {
    expect(strongestOf(member({ match: 0, detail: ready(cited(false, 'Wrote it')) }))).toEqual({ kind: 'none' });
  });

  it('clientBrand: a colour gets its readable text colour; none keeps the accent', () => {
    expect(clientBrand('#FFDA33')).toEqual({ color: '#FFDA33', onColor: expect.stringMatching(/^#[0-9A-F]{6}$/) });
    expect(clientBrand(null)).toEqual({ color: null, onColor: null });
  });
});
