import { describe, expect, it } from 'vitest';
import { splitEmpty, type MetricReading, type MetricValue } from './value.ts';

const NYA: MetricValue = { basis: 'not_yet_available', value: null };
const row = (key: MetricReading['key'], actual: MetricValue, projection: MetricValue = NYA) => ({
  reading: { key, actual, baseline: NYA, projection } as MetricReading,
});

describe('splitEmpty (AIV-P1-327)', () => {
  it('keeps rows with an actual or a projection and groups the rest', () => {
    const rows = [
      row('time_to_decision', { basis: 'observed', value: 6, sample: { n: 4, of: 4 } }),
      row('hiring_manager_hours_per_hire', NYA, { basis: 'projection', value: 7, sample: { n: 1, of: 1 } }),
      row('evidence_coverage', NYA),
      {
        reading: {
          ...row('shortlist_acceptance_rate', NYA).reading,
          baseline: { basis: 'baseline', value: 24 },
        } as never,
      },
    ];
    const { filled, empty } = splitEmpty(rows);
    expect(filled.map((r) => r.reading.key)).toEqual([
      'time_to_decision',
      'hiring_manager_hours_per_hire',
      'shortlist_acceptance_rate',
    ]);
    expect(empty.map((r) => r.reading.key)).toEqual(['evidence_coverage']);
  });

  it('keeps a figureless row that has a next step ("1 decision pack is waiting")', () => {
    const rows = [
      { ...row('time_to_decision', NYA), next: { key: 'openPack', count: 1 } },
      { ...row('evidence_coverage', NYA), next: { key: 'none' } },
    ];
    const { filled, empty } = splitEmpty(rows);
    expect(filled.map((r) => r.reading.key)).toEqual(['time_to_decision']);
    expect(empty.map((r) => r.reading.key)).toEqual(['evidence_coverage']);
  });
});
