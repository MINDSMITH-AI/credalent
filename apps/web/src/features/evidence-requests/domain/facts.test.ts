import { FACT_ASKS } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { FACT_PARTS } from '@/features/candidate-apply/domain/practicalDetails.ts';
import { saveFactsInput, toggled } from './facts.ts';

// AIV-P2-163: the request form's "Practical facts" block. Names of facts only, never a value.
describe('the "Practical facts" block', () => {
  it("lists exactly the evidence module's parts, in its order", () => {
    expect(FACT_PARTS).toEqual(FACT_ASKS);
  });

  it('a tick adds a part and an untick removes it, always in the block order', () => {
    expect(toggled(['shifts'], 'salary', true)).toEqual(['salary', 'shifts']);
    expect(toggled(['salary', 'shifts'], 'salary', false)).toEqual(['shifts']);
    expect(toggled([], 'notice', false)).toEqual([]);
  });

  it('refuses anything off the list, such as a protected trait', () => {
    const requestId = '0190d4a2-0000-7000-8000-0000000000d1';
    expect(saveFactsInput.safeParse({ requestId, facts: ['notice'] }).success).toBe(true);
    for (const facts of [['nationality'], ['age'], ['photo']])
      expect(saveFactsInput.safeParse({ requestId, facts }).success).toBe(false);
  });
});
