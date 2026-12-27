// The skill record form (AIV-P1-558, DESIGN.md Forms): what it holds, how it is checked before it is sent and what each
// footer button sends. Pure (ADR-003); the jobs module's schema is the rule, the server checks again.
import { SKILL_CATEGORIES, type EntryState, type SkillCategory } from '@credalent/jobs';
import { draftSkillSchema, type DraftModel, type SkillRow } from './catalogueEditor.ts';
import { keyFromName, problemsOf, reasonOrUndefined } from './catalogueForm.ts';

export { keyFromName, SKILL_CATEGORIES };

/** One alias: its text and the job family that tells it apart from the same alias on another skill (null for none). */
export type AliasValue = { alias: string; context: string | null };

export type SkillValues = {
  key: string;
  name: string;
  category: SkillCategory | '';
  description: string;
  levels: { 1: string; 2: string; 3: string; 4: string; 5: string };
  aliases: AliasValue[];
  /** Its links to competencies, sent back as they are: they are managed from the competency's page (AIV-P1-683). */
  links: SkillRow['links'];
  duplicateReason: string;
  reason: string;
};

/** Where a skill is opened from the review queue: the proposal it approves, with what the assistant saw. */
export type SkillProposalSeed = {
  id: string;
  name: string;
  categoryGuess: SkillCategory | null;
  excerpt: string | null;
};

export const newSkillValues = (seed?: SkillProposalSeed): SkillValues => ({
  key: seed ? keyFromName(seed.name) : '',
  name: seed?.name ?? '',
  category: seed?.categoryGuess ?? '',
  description: '',
  levels: { 1: '', 2: '', 3: '', 4: '', 5: '' },
  aliases: [],
  links: [],
  duplicateReason: '',
  reason: '',
});

export const skillValuesFor = (row: SkillRow): SkillValues => ({
  key: row.key,
  name: row.name,
  category: row.category,
  description: row.description,
  levels: { ...row.levels },
  aliases: row.aliases.map((a) => ({ ...a })),
  links: row.links,
  duplicateReason: '',
  reason: '',
});

/**
 * What a footer button sends. "Save draft" on a new skill stores a draft; saving a draft skill keeps it, publishing moves it to
 * published in the same save. A proposal's approval is always published (nothing proposed is offered before).
 */
export const skillSave = (
  { version, revision }: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  { aliases, links, duplicateReason, reason, ...v }: SkillValues,
  proposalId?: string,
) => ({
  version,
  revision,
  adding,
  ...v,
  key: v.key.trim(),
  aliases,
  links: links.map((l) => ({ ...l })),
  // Save is the main save: a draft entry moves to published in the same save.
  ...(!adding && entry === 'draft' ? { draft: false } : {}),
  ...(reasonOrUndefined(duplicateReason) && { duplicateReason: reasonOrUndefined(duplicateReason) }),
  ...(reasonOrUndefined(reason) && { reason: reasonOrUndefined(reason) }),
  ...(proposalId && { proposalId }),
});

export const checkSkill = (
  draft: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  v: SkillValues,
  reasonNeeded: boolean,
  proposalId?: string,
) => {
  const problems = problemsOf(draftSkillSchema.safeParse(skillSave(draft, adding, entry, v, proposalId)).error);
  // Save needs the reason; a field checked as it is left does not ask for it yet.
  return reasonNeeded && !v.reason.trim() ? { ...problems, reason: true as const } : problems;
};
