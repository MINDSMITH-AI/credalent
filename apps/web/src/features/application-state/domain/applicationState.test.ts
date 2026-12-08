import type { JobRanking } from '@credalent/assessment';
import { describe, expect, it } from 'vitest';
import { assessedPeople, inInbox, stillToAssess } from './applicationState.ts';

// AIV-P1-321: 9 applications, 8 of them assessed, whatever the intake stage says.
const ranked = (ids: string[]) =>
  ({ status: 'ranked', rows: ids.map((candidateId) => ({ candidateId })) }) as unknown as JobRanking;
const nine = Array.from({ length: 9 }, (_, i) => ({ personId: `p${i}`, stage: 'new' as const }));

describe('assessed', () => {
  it('is the people the ranking holds, and no one before the scoring guide is approved', () => {
    expect([...assessedPeople(ranked(['p1', 'p2']))]).toEqual(['p1', 'p2']);
    expect(assessedPeople({ status: 'awaiting_rubric' } as JobRanking).size).toBe(0);
    expect(assessedPeople(undefined).size).toBe(0);
  });

  it('leaves exactly one of nine in the Inbox when eight are assessed, even at intake stage "new"', () => {
    const assessed = assessedPeople(ranked(nine.slice(1).map((a) => a.personId)));
    expect(stillToAssess(nine, assessed).map((a) => a.personId)).toEqual(['p0']);
    expect(nine.filter((a) => inInbox(a, assessed))).toHaveLength(1);
  });

  it('keeps people past assessment out of the Inbox by stage too', () => {
    expect(inInbox({ personId: 'p0', stage: 'interview' }, new Set())).toBe(false);
    expect(inInbox({ personId: 'p0', stage: 'first_pass_done' }, new Set())).toBe(true);
  });
});
