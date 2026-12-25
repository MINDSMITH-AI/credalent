// How a skill's gap state is drawn (AIV-P1-564): always an icon and a word (AGENTS.md 4). Pure; type-only import.
import type { AskedState, SkillGapState } from '@credalent/assessment';

export const SKILL_STATE_TONE: Record<
  SkillGapState,
  'supported' | 'needsValidation' | 'contradiction' | 'informational'
> = {
  verified: 'supported',
  supported: 'supported',
  submitted: 'informational',
  requested: 'informational',
  claimed: 'needsValidation',
  insufficient: 'needsValidation',
  not_mentioned: 'needsValidation',
  contradicted: 'contradiction',
};

/** One skill's state on a candidate, and what was already asked about it (never asked twice). */
export type SkillGapView = { state: SkillGapState; gap: boolean; asked: { state: AskedState; at: Date } | null };

/** The id a skill's row has on the profile, which Compare and the interview questions link to. */
export const skillAnchor = (skillId: string) => `skill-${skillId.replace(/[^\w-]/g, '-')}`;
