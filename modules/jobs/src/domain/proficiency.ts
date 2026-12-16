// The proficiency framework (AIV-P1-557): the five levels a competency, a rubric and a mapped link share, and the key of
// the framework that names them. The words are i18n keys (`proficiency.level` in packages/i18n/messages/en.json).
// shortcut: the framework is code, not a versioned table; move it to catalogue master data when a second framework is
// needed (a version would then pin its framework key).
export const PROFICIENCY_FRAMEWORK = 'credalent-v1';

export const PROFICIENCY_LEVELS = [1, 2, 3, 4, 5] as const;
export type ProficiencyLevel = (typeof PROFICIENCY_LEVELS)[number];

/** Level keys in level order: 1 Foundation, 2 Developing, 3 Proficient, 4 Advanced, 5 Expert. */
export const PROFICIENCY_LEVEL_KEYS = ['foundation', 'developing', 'proficient', 'advanced', 'expert'] as const;
export type ProficiencyLevelKey = (typeof PROFICIENCY_LEVEL_KEYS)[number];

export const proficiencyKey = (level: ProficiencyLevel): ProficiencyLevelKey =>
  PROFICIENCY_LEVEL_KEYS[level - 1] ?? 'foundation';
