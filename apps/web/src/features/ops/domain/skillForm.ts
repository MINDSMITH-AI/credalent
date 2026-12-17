// The skill record form (AIV-P1-558, DESIGN.md Forms): what it holds, how it is checked before it is sent and what each
// footer button sends. Pure (ADR-003); the jobs module's schema is the rule, the server checks again.
import {
  IMPORTANCE_LEVELS,
  LINK_ROLES,
  SKILL_CATEGORIES,
  type EntryState,
  type LinkRole,
  type SkillCategory,
} from '@credalent/jobs';
import { draftSkillSchema, type DraftModel, type SkillRow } from './catalogueEditor.ts';
import { problemsOf, reasonOrUndefined, type SaveMode } from './catalogueForm.ts';

export { IMPORTANCE_LEVELS, LINK_ROLES, SKILL_CATEGORIES };

/** One alias row: its text and the job family that tells it apart from the same alias on another skill ('' for none). */
export type AliasValue = { alias: string; context: string };
/** One link row: the competency as `competencyTarget` encodes it ('' until chosen), its importance and its role. */
export type LinkValue = { target: string; importance: number; role: LinkRole };

export type SkillValues = {
  key: string;
  name: string;
  category: SkillCategory | '';
  description: string;
  levels: { 1: string; 2: string; 3: string; 4: string; 5: string };
  aliases: AliasValue[];
  links: LinkValue[];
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

/** A key the form starts a new skill with, from its name: the catalogue's key rule, fixed once saved. */
export const keyFromName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 's_$1')
    .slice(0, 48);

/** A competency the form may link: its pack (null for a job type's starter) and its name. */
export type CompetencyOption = { value: string; label: string };

/** The value a link row holds for a competency, and back. */
export const competencyTarget = (packKey: string | null, competency: string) => JSON.stringify([packKey, competency]);
const targetOf = (target: string): { packKey: string | null; competency: string } => {
  try {
    const [packKey, competency] = JSON.parse(target) as [string | null, string];
    return { packKey, competency };
  } catch {
    return { packKey: null, competency: '' };
  }
};

/**
 * The competencies a skill may link: every pack competency not archived, and every starter of a job type not archived
 * (a starter named by two job types once). Labelled with their pack or job type, so two kits' look-alikes are told apart.
 */
export function competencyOptions(draft: DraftModel): CompetencyOption[] {
  const packs = draft.packs
    .filter((p) => p.status !== 'archived')
    .flatMap((p) =>
      p.competencies
        .filter((c) => c.status !== 'archived')
        .map((c) => ({ value: competencyTarget(p.key, c.name), label: `${p.label} · ${c.name}` })),
    );
  const seen = new Set<string>();
  const starters = draft.jobTypeEntries
    .filter((t) => t.status !== 'archived')
    .flatMap((t) => t.starters.map((s) => ({ s, label: `${t.label} · ${s}` })))
    .filter(({ s }) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
    .map(({ s, label }) => ({ value: competencyTarget(null, s), label }));
  return [...starters, ...packs];
}

export const skillValuesFor = (row: SkillRow): SkillValues => ({
  key: row.key,
  name: row.name,
  category: row.category,
  description: row.description,
  levels: { ...row.levels },
  aliases: row.aliases.map((a) => ({ alias: a.alias, context: a.context ?? '' })),
  links: row.links.map((l) => ({
    target: competencyTarget(l.packKey, l.competency),
    importance: l.importance,
    role: l.role,
  })),
  duplicateReason: '',
  reason: '',
});

/**
 * What a footer button sends. "Add as draft" stores a draft skill; saving a draft skill keeps it, publishing moves it to
 * published in the same save. A proposal's approval is always published (nothing proposed is offered before).
 */
export const skillSave = (
  { version, revision }: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  { aliases, links, duplicateReason, reason, ...v }: SkillValues,
  mode: SaveMode,
  proposalId?: string,
) => ({
  version,
  revision,
  adding,
  ...v,
  key: v.key.trim(),
  aliases: aliases.map((a) => ({ alias: a.alias, context: a.context || null })),
  links: links.map((l) => ({ ...targetOf(l.target), importance: l.importance, role: l.role })),
  ...(adding ? (mode === 'draft' ? { draft: true } : {}) : entry === 'draft' ? { draft: mode === 'draft' } : {}),
  ...(reasonOrUndefined(duplicateReason) && { duplicateReason: reasonOrUndefined(duplicateReason) }),
  ...(reasonOrUndefined(reason) && { reason: reasonOrUndefined(reason) }),
  ...(proposalId && { proposalId }),
});

export const checkSkill = (
  draft: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  v: SkillValues,
  mode: SaveMode,
  proposalId?: string,
) => {
  const problems = problemsOf(draftSkillSchema.safeParse(skillSave(draft, adding, entry, v, mode, proposalId)).error);
  // Publishing needs the reason; a draft takes one if given.
  return mode === 'publish' && !v.reason.trim() ? { ...problems, reason: true as const } : problems;
};
