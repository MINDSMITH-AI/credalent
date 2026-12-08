import { describe, expect, it } from 'vitest';
import { STAGES } from '@credalent/intake';
import { pageCount, toAllPeopleRows } from './allPeople.ts';

// AIV-P2-139: where a person is, in words, for every stage, a closed job and no job. Synthetic cast.
const at = (day: number) => new Date(`2026-11-${String(day).padStart(2, '0')}T08:00:00.000Z`);
const jobs = [
  { id: 'j-ai', title: 'Senior AI Engineer', closed: false },
  { id: 'j-old', title: 'Data Engineer, Marketplace', closed: true },
];
const one = { id: 'p-1', name: 'Sara Al Qahtani', createdAt: at(1) };
const app = (jobId: string, stage: (typeof STAGES)[number], day = 10) => ({
  personId: 'p-1',
  jobId,
  stage,
  receivedAt: at(day),
});

describe('toAllPeopleRows', () => {
  it.each(STAGES)('a live job in stage %s reads as that stage; the pool is the pool', (stage) => {
    const [row] = toAllPeopleRows([one], [app('j-ai', stage)], jobs);
    expect(row?.places).toEqual([
      { jobId: 'j-ai', jobTitle: 'Senior AI Engineer', kind: stage === 'in_pool' ? 'pool' : 'stage', stage },
    ]);
  });

  it('a closed job reads as closed, except for the talent pool', () => {
    const [closed] = toAllPeopleRows([one], [app('j-old', 'interview')], jobs);
    expect(closed?.places[0]?.kind).toBe('closed');
    const [pool] = toAllPeopleRows([one], [app('j-old', 'in_pool')], jobs);
    expect(pool?.places[0]?.kind).toBe('pool');
  });

  it('a person on no job has no places and no latest arrival; the order given is kept', () => {
    const other = { id: 'p-2', name: null, createdAt: at(2) };
    const rows = toAllPeopleRows([other, one], [app('j-ai', 'new', 12), app('j-old', 'new', 11)], jobs);
    expect(rows.map((r) => r.personId)).toEqual(['p-2', 'p-1']);
    expect(rows[0]).toMatchObject({ places: [], latestArrival: null, name: null });
    expect(rows[1]?.places.map((p) => p.jobId)).toEqual(['j-ai', 'j-old']);
    expect(rows[1]?.latestArrival).toEqual(at(12));
  });

  it('counts pages, at least one', () => {
    expect([0, 50, 51, 148].map(pageCount)).toEqual([1, 1, 2, 3]);
  });
});
