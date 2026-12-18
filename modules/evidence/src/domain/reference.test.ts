import { it, expect } from 'vitest';
import { referenceSchema } from './reference.ts';

const schema = referenceSchema('2026-12-04');
const claim = {
  itemId: '0190d4a2-0000-7000-8000-00000000a1e1',
  answer: 'confirmed',
  notes: 'Worked on the deployment',
};
const valid = {
  candidateId: '0190d4a2-0000-7000-8000-00000000a1e2',
  jobId: '0190d4a2-0000-7000-8000-00000000a1e3',
  calledOn: '2026-12-04',
  calledRole: 'manager',
  origin: 'nominated',
  relativeLevel: 'more_senior',
  overlapFrom: '2023-03',
  overlapTo: '2025-06',
  claims: [claim],
};
it('records only a role, valid overlap and distinct answers on the call', () => {
  expect(schema.parse(valid)).toEqual(valid);
  for (const invalid of [
    { calledRole: 'friend' },
    { calledOn: '2026-12-05' },
    { overlapFrom: '2025-07' },
    { overlapTo: '2027-01' },
    { overlapTo: '2025-13' },
    { claims: [] },
    { claims: [claim, claim] },
    { claims: [{ ...claim, notes: ' ' }] },
    { name: 'referee' },
  ])
    expect(schema.safeParse({ ...valid, ...invalid }).success).toBe(false);
});
