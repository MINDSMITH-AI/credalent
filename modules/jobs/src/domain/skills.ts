// The skills catalogue (AIV-P1-558, ADR-013 amendment): skills, their aliases and their links to competencies, as
// versioned master data beside the packs. Pure: no database, no clock.
import { isOffered, nameKey, type EntryState } from './catalogue.ts';

export const SKILL_CATEGORIES = [
  'technical',
  'tool',
  'framework',
  'method',
  'domain',
  'behavioural',
  'leadership',
] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** How a skill serves a competency: fundamental ones carry it, supporting ones round it out. */
export const LINK_ROLES = ['fundamental', 'supporting'] as const;
export type LinkRole = (typeof LINK_ROLES)[number];

/**
 * Importance of a skill to one competency, an integer 1 to 5 (the smallest scale that tells "central" from "marginal"):
 * 5 is what the competency cannot be shown without, 1 is nice to have.
 */
export const IMPORTANCE_LEVELS = [1, 2, 3, 4, 5] as const;

/** A skill's five level descriptions, on the proficiency framework's levels (AIV-P1-557). */
export type SkillLevels = {
  readonly 1: string;
  readonly 2: string;
  readonly 3: string;
  readonly 4: string;
  readonly 5: string;
};

/** Another way to write a skill. `context` is a job family key that tells apart an alias two skills share. */
export type SkillAlias = { readonly alias: string; readonly context: string | null };

/**
 * A skill's link to one competency of the catalogue version. The competency is named the way rubrics name theirs: its
 * pack (null for a job type's starter competency) and its name.
 *
 * Dedup and weighting rule when a skill is linked under several competencies (enforced by AIV-P1-563, which scores; this
 * ticket records the links only): one piece of evidence for a skill is counted once under each competency that links
 * it, at that link's importance, never summed across competencies and never twice under one; at equal importance a
 * fundamental link weighs more than a supporting one. A skill cannot link twice to one competency.
 *
 * shortcut: a link follows its competency by name, as a rubric does, so renaming a competency leaves its links pointing
 * at the old name until they are saved again; give competencies a stable id (see EditorCompetency) when a rename is common.
 */
export type SkillLink = {
  readonly packKey: string | null;
  readonly competency: string;
  readonly importance: number;
  readonly role: LinkRole;
};

export type CatalogueSkill = {
  readonly key: string;
  readonly name: string;
  readonly category: SkillCategory;
  readonly description: string;
  readonly levels: SkillLevels;
  readonly aliases: readonly SkillAlias[];
  readonly links: readonly SkillLink[];
  readonly state: EntryState;
};

/**
 * An alias or name compared without case, punctuation or extra spaces: letters, marks and digits stay, so do `+` and `#`
 * ("C++", "C#" and "C" are three skills) and a dot inside a word (".js", ".NET"), so "LangChain.js" never reads as
 * "LangChain". Anything else, and a dot ending a word, becomes one space.
 */
export const normaliseAlias = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#.]+/gu, ' ')
    .replace(/\.(?![\p{L}\p{N}])/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A link's identity inside one skill: its pack and its competency name without case or extra spaces. */
export const linkKey = (link: Pick<SkillLink, 'packKey' | 'competency'>) =>
  `${link.packKey ?? ''}:${nameKey(link.competency)}`;

/** The first link to a competency the list already links, or undefined. */
export const repeatedLink = (links: readonly Pick<SkillLink, 'packKey' | 'competency'>[]) =>
  links.find((l, i) => links.findIndex((o) => linkKey(o) === linkKey(l)) !== i);

/** The first alias that repeats another of the skill or its own name (they all normalise to the same text), or undefined. */
export const repeatedAlias = (name: string, aliases: readonly SkillAlias[]) => {
  const seen = new Set([normaliseAlias(name)]);
  return aliases.find((a) => {
    const n = normaliseAlias(a.alias);
    if (!n || seen.has(n)) return true;
    seen.add(n);
    return false;
  });
};

/** What looking a text up gives: one skill, several that share it (never guessed), or none. */
export type SkillMatch =
  | { readonly kind: 'resolved'; readonly key: string }
  | { readonly kind: 'ambiguous'; readonly keys: readonly string[] }
  | { readonly kind: 'unresolved' };

type Lookup = Pick<CatalogueSkill, 'key' | 'name' | 'aliases' | 'state'>;

/**
 * Looks `text` up among the offered skills by canonical name or alias. One skill that has it wins. Several skills that
 * share it are resolved only by `context` (a job family key): when exactly one of them holds the text under that
 * context, it wins; with no context, or none or two matching, the answer is `ambiguous` and no skill is chosen. A
 * draft or archived skill is never found.
 */
export function resolveSkill(skills: readonly Lookup[], text: string, context?: string | null): SkillMatch {
  const wanted = normaliseAlias(text);
  if (!wanted) return { kind: 'unresolved' };
  // The contexts each offered skill holds the text under; a canonical name holds it under none (null).
  const found = skills.filter(isOffered).flatMap((s) => {
    const contexts = [
      ...(normaliseAlias(s.name) === wanted ? [null] : []),
      ...s.aliases.filter((a) => normaliseAlias(a.alias) === wanted).map((a) => a.context),
    ];
    return contexts.length ? [{ key: s.key, contexts }] : [];
  });
  const [only, ...rest] = found;
  if (!only) return { kind: 'unresolved' };
  if (rest.length === 0) return { kind: 'resolved', key: only.key };
  const byContext = context ? found.filter((f) => f.contexts.includes(context)) : [];
  const [chosen, ...others] = byContext;
  return chosen && others.length === 0
    ? { kind: 'resolved', key: chosen.key }
    : { kind: 'ambiguous', keys: found.map((f) => f.key) };
}

/**
 * The skill, other than `self`, whose name or alias reads like `name` (AIV-P1-558: a new or renamed skill that looks like
 * another needs a reason). Draft and archived skills count: a retired key and name are never reused.
 */
export const findSkillDuplicate = (
  skills: readonly Pick<CatalogueSkill, 'key' | 'name' | 'aliases'>[],
  name: string,
  self: string | null,
) => {
  const wanted = normaliseAlias(name);
  return skills.find(
    (s) =>
      s.key !== self &&
      (normaliseAlias(s.name) === wanted || s.aliases.some((a) => normaliseAlias(a.alias) === wanted)),
  );
};

const tokens = (text: string) => new Set(normaliseAlias(text).split(' ').filter(Boolean));

/**
 * The existing skills a proposed name is nearest to, for the review queue: by words in common with a skill's name or
 * aliases (a share of at least a third), or one name's words all inside the other's. No embeddings (ADR-013 amendment); a person decides.
 */
export function nearestSkills(
  skills: readonly Pick<CatalogueSkill, 'key' | 'name' | 'aliases' | 'state'>[],
  name: string,
  limit = 3,
): { key: string; name: string }[] {
  const wanted = tokens(name);
  if (wanted.size === 0) return [];
  return skills
    .filter((s) => s.state !== 'archived')
    .map((s) => {
      const best = [s.name, ...s.aliases.map((a) => a.alias)].map((candidate) => {
        const other = tokens(candidate);
        const shared = [...wanted].filter((w) => other.has(w)).length;
        // One name's words all inside the other's ("Vector search" in "Vector search tuning").
        const inside = shared === Math.min(wanted.size, other.size) && shared > 0;
        return Math.max(shared / (wanted.size + other.size - shared), inside ? 0.5 : 0);
      });
      return { key: s.key, name: s.name, score: Math.max(...best) };
    })
    .filter((s) => s.score >= 1 / 3)
    .toSorted((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
    .slice(0, limit)
    .map(({ key, name: n }) => ({ key, name: n }));
}
