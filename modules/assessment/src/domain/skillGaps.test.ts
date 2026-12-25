import { describe, expect, it } from 'vitest';
import { isSkillGap, skillGapState, type SkillRow } from './skillGaps.ts';

const citation = (over: Partial<SkillRow['citations'][number]> = {}): SkillRow['citations'][number] => ({
  itemId: 'i1',
  start: 0,
  end: 4,
  confidence: 1,
  level: 3,
  strength: 'medium',
  provenance: 'submitted',
  backed: true,
  ...over,
});
const row = (over: Partial<SkillRow> = {}) =>
  ({ level: null, required: 4, claimed: null, evidenceCount: 0, citations: [], ...over }) as SkillRow;
const claimed = row({ claimed: 3, evidenceCount: 1, citations: [citation({ backed: false, provenance: 'claim' })] });

describe('Feature: Skill-level decision intelligence', () => {
  it.each([
    ['not_mentioned', row(), undefined],
    ['claimed', claimed, undefined],
    ['requested', claimed, { state: 'requested', assessed: false }],
    ['submitted', claimed, { state: 'submitted', assessed: false }],
    ['supported', row({ level: 3, citations: [citation()] }), { state: 'submitted', assessed: true }],
    ['verified', row({ level: 3, citations: [citation({ provenance: 'corroborated' })] }), undefined],
    ['insufficient', row({ unresolved: true }), undefined],
    ['insufficient', row({ setAside: true }), undefined],
    ['insufficient', row(), { state: 'declined', assessed: true }],
    // Read and found nothing: the claim is what is left.
    ['claimed', claimed, { state: 'submitted', assessed: true }],
    ['contradicted', row({ level: 3, contradicted: true, citations: [citation()] }), undefined],
  ] as const)('Scenario Outline: the state %s', (state, skill, asked) => {
    expect(skillGapState(skill, asked)).toBe(state);
  });

  // SAFETY: mutation check: dropped `c.level >= level` in skillGapState -> this test failed
  it('is not verified when the second source confirms only a lower level (AGENTS.md 1.6)', () => {
    const citations = [citation({ level: 4 }), citation({ level: 2, provenance: 'corroborated' })];
    expect(skillGapState(row({ level: 4, citations }))).toBe('supported');
  });

  it('Scenario: nothing proven, or below the need, or disputed, is still a gap', () => {
    expect(isSkillGap(row())).toBe(true);
    expect(isSkillGap(row({ level: 3 }))).toBe(true);
    expect(isSkillGap(row({ level: 4 }))).toBe(false);
    expect(isSkillGap(row({ level: 4, contradicted: true }))).toBe(true);
  });
});
