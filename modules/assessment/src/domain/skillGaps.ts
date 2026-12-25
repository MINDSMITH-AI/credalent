// Skill-level gaps (AIV-P1-564): words derived from the skill score's own inputs, never a second score. Pure.
import type { SkillScore } from './skills.ts';

export type SkillRow = SkillScore['rows'][number];

/** What an evidence request already asked about one skill (the evidence module's `listSkillAsks`). */
export type AskedState = 'requested' | 'submitted' | 'declined';

export const SKILL_GAP_STATES = [
  'contradicted',
  'verified',
  'supported',
  'submitted',
  'requested',
  'claimed',
  'insufficient',
  'not_mentioned',
] as const;
export type SkillGapState = (typeof SKILL_GAP_STATES)[number];

/**
 * One state per skill. Work that backs a level wins over anything asked; a claim counts zero (AGENTS.md 1.6), so it is
 * never "supported". `assessed`: the answer to the last ask has been read, so "Submitted, not yet assessed" is over.
 */
export function skillGapState(
  row: Pick<SkillRow, 'level' | 'claimed' | 'evidenceCount' | 'citations' | 'unresolved' | 'contradicted' | 'setAside'>,
  asked?: { state: AskedState; assessed: boolean },
): SkillGapState {
  if (row.contradicted) return 'contradicted';
  const { level } = row;
  if (level !== null)
    // Verified only when a second source confirms the level shown, not a lower one (AGENTS.md 1.6).
    return row.citations.some((c) => c.backed && c.provenance === 'corroborated' && c.level >= level)
      ? 'verified'
      : 'supported';
  if (asked?.state === 'submitted' && !asked.assessed) return 'submitted';
  if (asked?.state === 'requested') return 'requested';
  if (row.claimed) return 'claimed';
  return row.evidenceCount > 0 || row.unresolved || row.setAside || asked ? 'insufficient' : 'not_mentioned';
}

/** A skill still to ask or probe: nothing proven at the needed level, or evidence that disagrees. */
export const isSkillGap = (row: Pick<SkillRow, 'level' | 'required' | 'contradicted'>) =>
  row.contradicted === true || row.level === null || row.level < row.required;
