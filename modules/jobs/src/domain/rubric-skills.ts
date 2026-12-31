// Skill requirements on a rubric version (AIV-P1-560, ADR-013 amendment): which skills a job needs under which of its
// competencies, how well, and the snapshot an approval pins. Pure: no database, no clock. Skill weights are their own
// scale; they never touch a competency's weight, and nothing here scores (AIV-P1-563 does).
import { nameKey, type EntryState } from './catalogue.ts';
import type { CatalogueVersion } from './catalogue.ts';
import { asLevels, resolveDefinition, type LibraryDefinition } from './library.ts';
import { COMPETENCY_TYPES, JobError } from './job.ts';
import type { SkillCategory } from './skills.ts';

export const REQUIREMENT_SOURCES = ['platform', 'workspace'] as const;
export type RequirementSource = (typeof REQUIREMENT_SOURCES)[number];

/** The most skills one rubric version requires. */
export const SKILL_REQUIREMENTS_MAX = 50;

/** What a recruiter saves: a skill (by key and where it comes from) under one or more competencies of this rubric. */
export type SkillRequirement = {
  skillKey: string;
  source: RequirementSource;
  /** Names of this rubric's competencies it sits under, at least one. */
  competencies: string[];
  levelNeeded: number;
  type: (typeof COMPETENCY_TYPES)[number];
  /** All requirements of a version have one, totalling 100, or none has. */
  weightPercent: number | null;
};

/** The skill as it was when the rubric was approved: what an approved rubric shows, whatever master data says now. */
export type ApprovedSkill = SkillRequirement & {
  name: string;
  aliases: readonly string[];
  levels: readonly (string | null)[];
  ambiguous: readonly string[];
  links: { packKey?: string | null; competency: string; role: 'fundamental' | 'supporting'; importance: number }[];
};
export type SkillSnapshot = {
  evaluation?: Pick<ApprovedSkill, 'aliases' | 'levels' | 'ambiguous' | 'links'>;

  name: string;
  category: SkillCategory;
  /** The description of the required level, '' when the skill has none for it. */
  levelText: string;
  source: RequirementSource;
};

/** A stored requirement; `snapshot` is null until the version is approved. */
export type StoredSkillRequirement = SkillRequirement & { snapshot: SkillSnapshot | null };

/** A skill as the library resolves it at one catalogue version: platform and the workspace's own. */
export type ResolvedSkill = {
  key: string;
  source: RequirementSource;
  name: string;
  category: SkillCategory;
  /** Other names for it, the workspace's library on top (the CV mention check, AIV-P2-159). */
  aliases: readonly string[];
  /** Five level descriptions in level order. */
  levels: readonly (string | null)[];
  /** Whether a new rubric may require it: false for a draft or archived platform skill or one gone from the catalogue. */
  offered: boolean;
  state: EntryState;
  links: readonly { packKey: string | null; competency: string }[];
};

/**
 * Every skill of `catalogue` (any state) with the workspace's definitions on top, plus the workspace's own skills.
 * A workspace's `new` definition is private and never overrides a platform key.
 */
export function resolveSkills(catalogue: CatalogueVersion, definitions: readonly LibraryDefinition[]): ResolvedSkill[] {
  const mine = new Map(definitions.filter((d) => d.kind === 'skill' && d.mode !== 'new').map((d) => [d.key, d]));
  const platform = catalogue.skills.map((s): ResolvedSkill => {
    const d = mine.get(s.key) ?? null;
    const resolved = resolveDefinition(
      {
        name: s.name,
        description: s.description,
        levels: asLevels(s.levels),
        indicators: [],
        negativeIndicators: [],
        aliases: s.aliases.map((a) => a.alias),
      },
      d,
    );
    return {
      key: s.key,
      source: 'platform',
      name: s.name,
      category: s.category,
      aliases: resolved.aliases,
      levels: resolved.levels,
      offered: s.state === 'published' || s.state === 'deprecated',
      state: s.state,
      links: s.links.map((l) => ({ packKey: l.packKey, competency: l.competency })),
    };
  });
  const own = definitions
    .filter((d) => d.kind === 'skill' && d.mode === 'new' && d.category)
    .map((d): ResolvedSkill => ({
      key: d.key,
      source: 'workspace',
      name: d.name,
      category: d.category as SkillCategory,
      aliases: d.aliases ?? [],
      levels: d.levels,
      offered: true,
      state: 'published',
      links: [],
    }));
  return [...platform, ...own];
}

export const snapshotOf = (skill: ResolvedSkill, level: number): SkillSnapshot => ({
  name: skill.name,
  category: skill.category,
  levelText: skill.levels[level - 1] ?? '',
  source: skill.source,
});

/**
 * Whether `text` names the skill by one of its names, as whole words: "Strong Python programming skills" names Python,
 * "JavaScript" does not name Java, nor "C++" C.
 */
export const namesSkill = (text: string, names: readonly string[]): boolean =>
  names.some((name) => {
    const words = nameKey(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return words !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}+#])`, 'u').test(nameKey(text));
  });

type Asked = Pick<SkillRequirement, 'levelNeeded' | 'type'>;

/**
 * The level and importance the competencies that name the skill ask of it, the higher of each; null when none names it.
 * One need has one level (AIV-P1-781): a new job's skill starts from this.
 */
export function askedByCompetencies(
  names: readonly string[],
  competencies: readonly (Asked & { name: string })[],
): Asked | null {
  const naming = competencies.filter((c) => namesSkill(c.name, names));
  return naming.length
    ? {
        levelNeeded: Math.max(...naming.map((c) => c.levelNeeded)),
        type: naming.some((c) => c.type === 'mandatory') ? 'mandatory' : 'desirable',
      }
    : null;
}

/** A competency that names a skill sitting under it, yet asks another level or importance of it (AIV-P1-781). */
export const levelConflicts = <
  S extends Asked & { name: string; aliases: readonly string[]; competencies: readonly string[] },
>(
  skills: readonly S[],
  competency: Asked & { name: string },
): S[] =>
  skills.filter(
    (s) =>
      s.competencies.some((c) => nameKey(c) === nameKey(competency.name)) &&
      namesSkill(competency.name, [s.name, ...s.aliases]) &&
      (s.levelNeeded !== competency.levelNeeded || s.type !== competency.type),
  );

const idOf = (r: Pick<SkillRequirement, 'skillKey' | 'source'>) => `${r.source}:${r.skillKey}`;

/**
 * Throws `JobError` unless the requirements form a valid set for a rubric whose competencies are `competencyNames`:
 * each skill once, at least one competency of this rubric, a level 1 to 5, and weights either all unset or all set and
 * totalling 100. A skill must be offered, except one `kept` (the version's latest stored set) already holds.
 */
export function assertValidSkillRequirements(
  requirements: readonly SkillRequirement[],
  competencyNames: readonly string[],
  skills: readonly Pick<ResolvedSkill, 'key' | 'source' | 'offered'>[],
  kept: readonly SkillRequirement[] = [],
): void {
  if (requirements.length > SKILL_REQUIREMENTS_MAX) throw new JobError('skill_limit');
  const names = new Set(competencyNames.map(nameKey));
  const seen = new Set<string>();
  for (const r of requirements) {
    if (seen.has(r.skillKey)) throw new JobError('skill_duplicate');
    seen.add(r.skillKey);
    const known = skills.find((s) => s.key === r.skillKey && s.source === r.source);
    if (!known || !(known.offered || kept.some((k) => idOf(k) === idOf(r)))) throw new JobError('skill_unknown');
    if (!Number.isInteger(r.levelNeeded) || r.levelNeeded < 1 || r.levelNeeded > 5) throw new JobError('skill_level');
    if (!COMPETENCY_TYPES.includes(r.type)) throw new JobError('skill_level');
    if (r.competencies.length === 0 || !r.competencies.every((c) => names.has(nameKey(c))))
      throw new JobError('skill_competency');
  }
  const weighted = requirements.filter((r) => r.weightPercent !== null);
  if (weighted.length === 0) return;
  if (weighted.length !== requirements.length) throw new JobError('skill_weights_mixed');
  if (
    weighted.some(
      (r) => !Number.isInteger(r.weightPercent) || (r.weightPercent ?? 0) < 1 || (r.weightPercent ?? 0) > 100,
    )
  )
    throw new JobError('skill_weight');
  if (weighted.reduce((sum, r) => sum + (r.weightPercent ?? 0), 0) !== 100) throw new JobError('skill_weights_total');
}

/** What an upgrade to a newer catalogue (or library) changes for one rubric's skills, for its preview. */
export type SkillChange =
  | { kind: 'added'; key: string; name: string }
  | { kind: 'renamed'; key: string; from: string; to: string }
  | { kind: 'deprecated'; key: string; name: string }
  | { kind: 'level_text'; key: string; name: string; level: number };

/**
 * The changes moving a rubric's skills to `after` brings, against the snapshot it was approved with: a required skill
 * renamed, deprecated or archived (or gone), or whose required-level text changed; and newly offered platform skills
 * linked to one of its competencies that it does not require yet. `before` is the keys offered at the old version.
 */
export function diffSkillUpgrade(input: {
  required: readonly Pick<StoredSkillRequirement, 'skillKey' | 'source' | 'levelNeeded' | 'snapshot'>[];
  competencies: readonly string[];
  before: ReadonlySet<string>;
  after: readonly ResolvedSkill[];
}): SkillChange[] {
  const { required, competencies, before, after } = input;
  const changes: SkillChange[] = [];
  const required$ = new Set(required.map(idOf));
  for (const r of required) {
    const now = after.find((s) => s.key === r.skillKey && s.source === r.source);
    const was = r.snapshot;
    if (!now || !now.offered || now.state === 'deprecated') {
      changes.push({ kind: 'deprecated', key: r.skillKey, name: was?.name ?? now?.name ?? r.skillKey });
      continue;
    }
    if (was && was.name !== now.name) changes.push({ kind: 'renamed', key: r.skillKey, from: was.name, to: now.name });
    if (was && was.levelText !== (now.levels[r.levelNeeded - 1] ?? ''))
      changes.push({ kind: 'level_text', key: r.skillKey, name: now.name, level: r.levelNeeded });
  }
  const names = new Set(competencies.map(nameKey));
  for (const s of after)
    if (
      s.source === 'platform' &&
      s.offered &&
      !before.has(s.key) &&
      !required$.has(idOf({ skillKey: s.key, source: s.source })) &&
      s.links.some((l) => names.has(nameKey(l.competency)))
    )
      changes.push({ kind: 'added', key: s.key, name: s.name });
  return changes;
}
