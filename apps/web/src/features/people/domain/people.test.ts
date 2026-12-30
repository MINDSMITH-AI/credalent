import { describe, expect, it } from 'vitest';
import type { CandidateRow } from '@/features/ranking/domain/ranking.ts';
import { ALL_JOBS, onStage, onStatusTab, parseTab, peopleOnTab, statusOf, toPeople } from './people.ts';

// AIV-P1-048: the Gherkin scenarios "All jobs", "One job tab", "Sorted furthest along first" and "Pool and Inbox are
// not mixed in". Synthetic cast only (docs/00-product/personas.md).
const at = new Date('2026-11-14T08:00:00.000Z');
const row = (personId: string, name: string, backed: number, more: Partial<CandidateRow> = {}): CandidateRow => ({
  id: `a-${personId}-${backed}`,
  personId,
  name,
  stage: 'new',
  score: {
    rank: 1,
    backedScore: backed,
    upperBound: backed + 10,
    verifiedScore: null,
    skills: [],
    meetsNeed: 3,
    competencyCount: 6,
    confidence: 'High',
    assessedAt: at,
    missing: [],
    investigate: [],
    band: null,
  },
  ...more,
});
const ai = { id: 'j-ai', title: 'Senior AI Engineer' };
const backend = { id: 'j-be', title: 'Staff Backend Engineer' };
const qa = { id: 'j-qa', title: 'QA Automation Engineer' };

describe('toPeople', () => {
  // AIV-P1-776. SAFETY: mutation check: sorted a person's jobs by stage alone -> this test failed (Sara read unscored)
  it('keeps a real score on the row when a further job cites nothing, and places the person by that score', () => {
    const empty = { score: null, noEvidence: true as const, stage: 'in_process' as const };
    const data = toPeople([
      { ...ai, rows: [row('sara', 'Sara Al Qahtani', 68)] },
      { ...backend, rows: [row('sara', 'Sara Al Qahtani', 0, empty)] },
      { ...qa, rows: [row('omar', 'Omar Alsuwaidi', 40)] },
    ]);
    expect(data.people.map((p) => [p.personId, p.job.jobTitle])).toEqual([
      ['sara', 'Senior AI Engineer'],
      ['omar', 'QA Automation Engineer'],
    ]);
    expect(data.people[0]?.others.map((j) => j.jobTitle)).toEqual(['Staff Backend Engineer']);
  });

  it('lists a person in two jobs once, on their furthest-along job, with the other job under it', () => {
    const data = toPeople([
      { ...ai, rows: [row('sara', 'Sara Al Qahtani', 68, { inPack: true })] },
      { ...backend, rows: [row('sara', 'Sara Al Qahtani', 46, { stage: 'interview' })] },
    ]);
    expect(data.people).toHaveLength(1);
    expect(data.people[0]?.job).toMatchObject({ jobTitle: 'Senior AI Engineer', row: { score: { backedScore: 68 } } });
    expect(data.people[0]?.others.map((j) => j.jobTitle)).toEqual(['Staff Backend Engineer']);
    expect(data.jobs).toEqual([
      { id: 'j-ai', title: 'Senior AI Engineer', count: 1 },
      { id: 'j-be', title: 'Staff Backend Engineer', count: 1 },
    ]);
  });

  it('AIV-P1-527: "In N jobs" is the live applications everywhere, on every tab, never fewer than the jobs listed', () => {
    const jobs = [
      { ...ai, rows: [row('sara', 'Sara Al Qahtani', 68)] },
      { ...backend, rows: [row('sara', 'Sara Al Qahtani', 46)] },
    ];
    const data = toPeople(jobs, { sara: 3 });
    expect(data.people[0]?.liveJobs).toBe(3);
    expect(peopleOnTab(data, 'j-be')[0]?.liveJobs).toBe(3);
    expect(toPeople(jobs, { sara: 1 }).people[0]?.liveJobs).toBe(2);
  });

  // mutation check: ranked every pack member above every stage -> this test failed (Arjun before Karim's Round 2 shortlist)
  it('puts people in a shortlist pack before people only assessed, then the higher evidence score', () => {
    const data = toPeople([
      {
        ...ai,
        rows: [
          row('hessa', 'Hessa Al Mazrouei', 72),
          row('arjun', 'Arjun Menon', 64, { inPack: true }),
          row('daniel', 'Daniel Novak', 55, { stage: 'interview' }),
          row('tarek', 'Tarek Mansour', 63),
          row('karim', 'Karim Nasser', 40, { stage: 'round2_shortlist' }),
          row('rana', 'Rana Khoury', 58, { stage: 'not_advanced' }),
        ],
      },
    ]);
    // A recorded Round 2 shortlist, then an undecided pack, then chosen for interview, then assessed, then not advanced.
    expect(data.people.map((p) => p.job.row.name)).toEqual([
      'Karim Nasser',
      'Arjun Menon',
      'Daniel Novak',
      'Hessa Al Mazrouei',
      'Tarek Mansour',
      'Rana Khoury',
    ]);
  });

  // SAFETY: mutation check: dropped the `!PROGRESS.includes(row.stage)` test -> this test failed (pool and withdrawn listed)
  it('leaves out the not yet assessed and anyone saved for later or withdrawn', () => {
    const data = toPeople([
      {
        ...qa,
        rows: [
          row('hessa', 'Hessa Al Mazrouei', 72),
          { ...row('omar', 'Omar Al Suwaidi', 0), score: null },
          row('priya', 'Priya Nair', 49, { stage: 'in_pool' }),
          row('huda', 'Huda Al Mansoori', 61, { stage: 'withdrawn' }),
        ],
      },
    ]);
    expect(data.people.map((p) => p.personId)).toEqual(['hessa']);
    expect(data.jobs).toEqual([{ id: 'j-qa', title: 'QA Automation Engineer', count: 1 }]);
  });

  // AIV-P1-776. SAFETY: mutation check: restored the `!row.score` skip in toPeople -> this test failed (11 listed of 16)
  it('lists all 16 assessed, the 5 with nothing cited after the scored, and nobody not yet assessed', () => {
    const scored = Array.from({ length: 11 }, (_, i) => row(`s${i}`, 'Sara Al Qahtani', i * 5));
    const unscored = Array.from({ length: 5 }, (_, i) => ({
      // One is furthest along: still listed after everyone scored.
      ...row(`u${i}`, 'Omar Al Suwaidi', 0, i === 0 ? { stage: 'interview' } : {}),
      score: null,
      noEvidence: true as const,
    }));
    const waiting = { ...row('h', 'Huda Al Mansoori', 0), score: null, held: true as const };
    const data = toPeople([{ ...ai, rows: [...unscored, waiting, ...scored] }]);
    expect(data.people.map((p) => p.personId)).toEqual([
      ...scored.map((r) => r.personId).toReversed(),
      ...unscored.map((r) => r.personId),
    ]);
    expect(data.jobs[0]?.count).toBe(16);
    expect(peopleOnTab(data, 'j-ai').map((p) => p.personId)).toEqual(data.people.map((p) => p.personId));
    expect(onStatusTab(data.people, 'awaiting').map((p) => p.personId)).toEqual(
      // The one chosen for interview has a round to book (Ready); the rest have a gap to close.
      expect.arrayContaining(unscored.slice(1).map((r) => r.personId)),
    );
  });

  it('has no rows and no tabs with no assessed people', () => {
    expect(toPeople([{ ...ai, rows: [] }])).toEqual({ jobs: [], live: {}, people: [] });
  });
});

describe('peopleOnTab', () => {
  const data = toPeople([
    { ...ai, rows: [row('sara', 'Sara Al Qahtani', 68, { inPack: true }), row('arjun', 'Arjun Menon', 64)] },
    { ...qa, rows: [row('sara', 'Sara Al Qahtani', 40), row('hessa', 'Hessa Al Mazrouei', 72)] },
  ]);

  it('shows a job tab with that job figures, even when it is not the person furthest-along job', () => {
    const rows = peopleOnTab(data, 'j-qa');
    expect(rows.map((p) => [p.job.row.name, p.job.row.score?.backedScore])).toEqual([
      ['Hessa Al Mazrouei', 72],
      ['Sara Al Qahtani', 40],
    ]);
    expect(rows[1]?.others.map((j) => j.jobTitle)).toEqual(['Senior AI Engineer']);
  });

  it('shows everyone on "All jobs"', () => {
    expect(peopleOnTab(data, ALL_JOBS)).toBe(data.people);
  });

  it('reads an unknown or missing job from the URL as "All jobs"', () => {
    expect(parseTab('j-qa', data)).toBe('j-qa');
    expect(parseTab('j-gone', data)).toBe(ALL_JOBS);
    expect(parseTab(null, data)).toBe(ALL_JOBS);
  });
});

// AIV-P1-516: the status tabs and the pipeline's stages (R-People).
describe('status tabs and stages', () => {
  const data = toPeople([
    {
      ...ai,
      rows: [
        row('hessa', 'Hessa Al Mazrouei', 72, { inPack: true }),
        row('tarek', 'Tarek Mansour', 5, { noEvidence: true, score: null }),
        row('karim', 'Karim Nasser', 40, { stage: 'interview' }),
      ],
    },
  ]);
  it('puts a person with a step to take in Ready, a gap to close in Awaiting evidence, and a booked round in All only', () => {
    const status = Object.fromEntries(data.people.map((p) => [p.personId, statusOf(p)]));
    expect(status).toEqual({ hessa: 'ready', karim: null, tarek: 'awaiting' });
    expect(onStatusTab(data.people, 'ready').map((p) => p.personId)).toEqual(['hessa']);
    expect(onStatusTab(data.people, 'all')).toHaveLength(3);
  });
  it('groups by where they stand now: a pack is Decision, a chosen candidate Interview', () => {
    expect(onStage(data.people, 'decision').map((p) => p.personId)).toEqual(['hessa']);
    expect(onStage(data.people, 'interview').map((p) => p.personId)).toEqual(['karim']);
    expect(onStage(data.people, null)).toHaveLength(3);
  });
});
