import { describe, expect, it } from 'vitest';
import { STAGES } from '@credalent/intake';
import { archiveNoteSince, pageCount, toAllPeopleRows } from './allPeople.ts';

// AIV-P2-139: where a person is, in words, for every stage, a closed job and no job. Synthetic cast.
const at = (day: number) => new Date(`2026-11-${String(day).padStart(2, '0')}T08:00:00.000Z`);
const jobs = [
  { id: 'j-ai', title: 'Senior AI Engineer', closed: false, team: null, createdAt: at(1) },
  { id: 'j-old', title: 'Data Engineer, Marketplace', closed: true, team: null, createdAt: at(1) },
];
const one = { id: 'p-1', name: 'Sara Al Qahtani', createdAt: at(1) };
const app = (jobId: string, stage: (typeof STAGES)[number], day = 10) => ({
  personId: 'p-1',
  jobId,
  stage,
  receivedAt: at(day),
});

describe('toAllPeopleRows', () => {
  // AIV-P2-219, "Same email, new CV": Tarek Mansour was first known to another group on 3 Oct and archived on 1 Nov;
  // she added him on 27 Dec, which restored him.
  // SAFETY: mutation check: read `createdAt` and `wasArchivedAt` as they are for her too -> this test failed (3 Oct,
  // and the archive note)
  it('a recruiter in a group reads the first arrival of the applications she sees, and no archive from before it', () => {
    const [known, archivedOn, added] = [
      new Date('2026-10-03T08:00:00.000Z'),
      new Date('2026-11-01T08:00:00.000Z'),
      new Date('2026-12-27T08:00:00.000Z'),
    ];
    const tarek = { id: 'p-1', name: 'Tarek Mansour', createdAt: known, wasArchivedAt: archivedOn };
    const hers = [
      { personId: 'p-1', jobId: 'j-ai', stage: 'new' as const, receivedAt: new Date('2026-12-28T08:00:00.000Z') },
      { personId: 'p-1', jobId: 'j-old', stage: 'new' as const, receivedAt: added },
    ];
    const [row] = toAllPeopleRows([tarek], hers, jobs, true);
    expect(row).toMatchObject({ firstArrived: added, wasArchivedAt: null });
    // An archive that began while she had him stays hers to read.
    const later = new Date('2026-12-29T08:00:00.000Z');
    expect(toAllPeopleRows([{ ...tarek, wasArchivedAt: later }], hers, jobs, true)[0]?.wasArchivedAt).toEqual(later);
    expect(archiveNoteSince(archivedOn, undefined)).toBeNull();
    // Anyone not in a group reads the record as it is.
    expect(toAllPeopleRows([tarek], hers, jobs)[0]).toMatchObject({ firstArrived: known, wasArchivedAt: archivedOn });
  });

  it.each(STAGES)('a live job in stage %s reads as that stage; the pool is the pool', (stage) => {
    const [row] = toAllPeopleRows([one], [app('j-ai', stage)], jobs);
    expect(row?.places).toEqual([
      { jobId: 'j-ai', jobTitle: 'Senior AI Engineer', kind: stage === 'in_pool' ? 'pool' : 'stage', stage },
    ]);
  });

  it('a closed job reads as closed, except for saved for later', () => {
    const [closed] = toAllPeopleRows([one], [app('j-old', 'interview')], jobs);
    expect(closed?.places[0]?.kind).toBe('closed');
    const [pool] = toAllPeopleRows([one], [app('j-old', 'in_pool')], jobs);
    expect(pool?.places[0]?.kind).toBe('pool');
  });

  // AIV-P1-527: removed and withdrawn applications are listed, but are not in the "In N jobs" figure.
  // SAFETY: mutation check: counted every place -> this test failed (3 instead of 2)
  it('counts only live applications in liveJobs, and still lists the removed and withdrawn ones', () => {
    const three = [
      { id: 'j-a', title: 'A', closed: false, team: null, createdAt: at(1) },
      { id: 'j-b', title: 'B', closed: false, team: null, createdAt: at(1) },
      { id: 'j-c', title: 'C', closed: false, team: null, createdAt: at(1) },
      { id: 'j-d', title: 'D', closed: false, team: null, createdAt: at(1) },
    ];
    const [row] = toAllPeopleRows(
      [one],
      [app('j-a', 'assessing'), app('j-b', 'interview'), app('j-c', 'removed'), app('j-d', 'withdrawn')],
      three,
    );
    expect(row?.places).toHaveLength(4);
    expect(row?.liveJobs).toBe(2);
  });

  it('a person on no job has no places and no latest arrival; the order given is kept', () => {
    const other = { id: 'p-2', name: null, createdAt: at(2) };
    const rows = toAllPeopleRows([other, one], [app('j-ai', 'new', 12), app('j-old', 'new', 11)], jobs);
    expect(rows.map((r) => r.personId)).toEqual(['p-2', 'p-1']);
    expect(rows[0]).toMatchObject({ places: [], latestArrival: null, name: null });
    expect(rows[1]?.places.map((p) => p.jobId)).toEqual(['j-ai', 'j-old']);
    expect(rows[1]?.latestArrival).toEqual(at(12));
  });

  it('Scenario: Same-titled jobs are told apart: by team, or by creation date when the team does not', () => {
    const qa = [
      { id: 'j-qa-1', title: 'QA Automation Engineer', closed: false, team: 'Payments platform', createdAt: at(3) },
      { id: 'j-qa-2', title: 'QA Automation Engineer', closed: false, team: 'Growth', createdAt: at(4) },
      { id: 'j-qa-3', title: 'QA Automation Engineer', closed: false, team: 'Growth', createdAt: at(5) },
    ];
    const [row] = toAllPeopleRows(
      [one],
      [app('j-qa-1', 'new'), app('j-qa-2', 'new'), app('j-qa-3', 'new'), app('j-ai', 'new')],
      [...jobs, ...qa],
    );
    expect(row?.places.map((p) => p.apart)).toEqual([
      { team: 'Payments platform' },
      { createdAt: at(4) },
      { createdAt: at(5) },
      undefined,
    ]);
  });

  it('counts pages, at least one', () => {
    expect([0, 10, 11, 28].map((total) => pageCount(total))).toEqual([1, 1, 2, 3]);
  });
});
