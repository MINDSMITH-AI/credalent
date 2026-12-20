import { describe, expect, it } from 'vitest';
import { isChecked, matchStates, type MatchCheck } from './matchRun.ts';

const check = (candidateId: string, over: Partial<MatchCheck> = {}): [string, MatchCheck] => [
  candidateId,
  {
    jobId: 'qa',
    candidateId,
    runId: 'r',
    rubricVersionId: 'v2',
    state: 'checked',
    signature: '1:1',
    updatedAt: new Date(0),
    ...over,
  },
];

describe('a match run', () => {
  it('is due again after new evidence, a new guide version or a failure', () => {
    const [, done] = check('hala');
    expect(isChecked(done, 'v2', '1:1')).toBe(true);
    expect(isChecked(done, 'v2', '2:5')).toBe(false);
    expect(isChecked(done, 'v3', '1:1')).toBe(false);
    expect(isChecked({ ...done, state: 'failed' }, 'v2', '1:1')).toBe(false);
    expect(isChecked(undefined, 'v2', '1:1')).toBe(false);
  });

  it('gives everyone eligible a state, those who arrived later included', () => {
    const checks = new Map([
      check('hala'),
      check('lukas', { state: 'failed', signature: null }),
      check('noura', { state: 'waiting', signature: null }),
    ]);
    const signatures = new Map([['hala', '1:1']]);
    const states = (stopped: 'budget' | null) =>
      matchStates(['hala', 'lukas', 'noura', 'late'], checks, 'v2', signatures, stopped).map((s) => s.state);
    expect(states(null)).toEqual(['checked', 'could_not_read', 'waiting', 'waiting']);
    expect(states('budget')).toEqual(['checked', 'could_not_read', 'budget_used_up', 'budget_used_up']);
  });
});
