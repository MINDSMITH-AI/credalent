// The catalogue as stored in the database (ADR-013): one version covers job types, regions, packs and hints.
import { z } from 'zod';
import type { CatalogueSkill } from './skills.ts';

export const CATALOGUE_STATUSES = ['draft', 'published'] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

/**
 * A definition's lifecycle (AIV-P1-555): draft is not offered, published is offered, deprecated is offered with a warning
 * and stays valid on jobs that use it, archived is hidden and kept for history. Stored per entry in each version.
 */
export const ENTRY_STATES = ['draft', 'published', 'deprecated', 'archived'] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

/**
 * The moves an operator may make. From archived only to draft (restore, AIV-P2-244): a restored entry is offered to
 * nobody until it is published. Its key was never free, so none is reused (ADR-013 point 5).
 */
export const ENTRY_TRANSITIONS: Readonly<Record<EntryState, readonly EntryState[]>> = {
  draft: ['published', 'archived'],
  published: ['deprecated', 'archived'],
  deprecated: ['published', 'archived'],
  archived: ['draft'],
};
export const canMoveEntry = (from: EntryState, to: EntryState): boolean => ENTRY_TRANSITIONS[from].includes(to);

/** Whether new jobs may pick the entry: published, or deprecated with a warning. */
export const isOffered = (entry: { readonly state: EntryState }): boolean =>
  entry.state === 'published' || entry.state === 'deprecated';
export const isArchived = (entry?: { readonly state: EntryState } | null): boolean => entry?.state === 'archived';

/** Label text per locale: `en` required, `ar` optional until the recruiter app ships in Arabic (ADR-013 point 10). */
export type Labels = { readonly en: string; readonly ar?: string };

/**
 * What levels 1, 3 and 5 of a competency look like in code (AIV-P1-190): short statements a reader can check in a
 * repository, the basis a code reading, a code question or a test run is judged against.
 */
export type CodeAnchors = {
  readonly 1: readonly string[];
  readonly 3: readonly string[];
  readonly 5: readonly string[];
};

/** A rubric competency's code anchors, by its opaque id (AIV-P1-190). */
export type CompetencyCodeAnchors = {
  readonly competencyId: string;
  readonly name: string;
  readonly anchors: CodeAnchors;
};

const statements = z.array(z.string().trim().min(1).max(200)).min(1);
export const codeAnchorsSchema = z.strictObject({ 1: statements, 3: statements, 5: statements });

/** A job type's default competency: a catalogue competency by key, with what Add a job pre-fills for it. */
export type JobTypeDefault = {
  readonly competency: string;
  readonly weightPercent: number;
  readonly levelNeeded: number;
  readonly type: 'mandatory' | 'desirable';
};

export type CatalogueJobType = {
  readonly key: string;
  readonly label: Labels;
  readonly evidence: Labels;
  /** Its default competencies' names, in order (the four starters in versions before the competency catalogue). */
  readonly starterCompetencies: readonly string[];
  /** Its default competencies with weight, level and type; empty in versions before the competency catalogue. */
  readonly defaults: readonly JobTypeDefault[];
  /** Code anchors per starter competency, by its name; empty for most job types. */
  readonly codeAnchors: Readonly<Record<string, CodeAnchors>>;
  readonly state: EntryState;
  /** The family this job type is a role in (AIV-P1-556); null for one an operator has not placed yet. */
  readonly family: string | null;
};

/** A job family (AIV-P1-556): the job types are its roles ("AI and LLM engineering" holds "Applied AI engineer"). */
export type CatalogueFamily = { readonly key: string; readonly label: Labels; readonly state: EntryState };

export type CatalogueRegion = { readonly key: string; readonly label: Labels; readonly state: EntryState };

/**
 * A competency's level descriptions (AIV-P1-557): all five once saved after the proficiency framework arrived; a version
 * published before it holds levels 1, 3 and 5 only and never changes (ADR-013 point 4), so 2 and 4 may be absent.
 */
export type LevelDescriptions = {
  readonly 1: string;
  readonly 2?: string;
  readonly 3: string;
  readonly 4?: string;
  readonly 5: string;
};

export type CatalogueCompetency = {
  readonly name: string;
  readonly meaning: string;
  readonly evidence: string;
  readonly levels: LevelDescriptions;
  /** What a reviewer sees at the level, and what suggests it is overstated: guidance only, never read by a score. */
  readonly indicators: readonly string[];
  readonly negativeIndicators: readonly string[];
  readonly appliesTo: readonly string[];
  readonly core: readonly string[];
  readonly levelNeeded: number;
  readonly type: 'desirable';
  readonly state: EntryState;
};

export type CatalogueHint = Omit<CatalogueCompetency, 'core'> & { readonly region: string };

/**
 * A platform competency (owner, 19 Dec 2026): one reusable definition that job types take as defaults and skills link
 * to by name (a link with no pack). Industry kits keep their own competencies.
 */
export type PlatformCompetency = {
  readonly key: string;
  readonly name: string;
  readonly meaning: string;
  readonly evidence: string;
  readonly levels: Required<LevelDescriptions>;
  readonly indicators: readonly string[];
  readonly negativeIndicators: readonly string[];
  readonly state: EntryState;
};

export type CataloguePack = {
  readonly key: string;
  readonly label: Labels;
  readonly state: EntryState;
  readonly competencies: readonly CatalogueCompetency[];
  readonly hints: readonly CatalogueHint[];
};

/** Every entry, retired ones flagged, each list in catalogue order. */
export type CatalogueVersion = {
  readonly version: number;
  readonly status: CatalogueStatus;
  readonly publishedAt: Date | null;
  readonly publishedBy: string | null;
  readonly reason: string | null;
  readonly families: readonly CatalogueFamily[];
  readonly jobTypes: readonly CatalogueJobType[];
  readonly regions: readonly CatalogueRegion[];
  readonly packs: readonly CataloguePack[];
  /** The platform competencies; empty in the versions before them. */
  readonly competencies: readonly PlatformCompetency[];
  /** The skills, each with its aliases and its links to competencies (AIV-P1-558); empty in the versions before it. */
  readonly skills: readonly CatalogueSkill[];
};

/** A version's entries without who published it and why, and without skills: what a recruiter's page needs. */
export type CatalogueContent = Pick<
  CatalogueVersion,
  'version' | 'families' | 'jobTypes' | 'regions' | 'packs' | 'competencies'
>;

/** A catalogue key (ADR-013 point 5), as the database's key format check has it. */
export const CATALOGUE_KEY = /^[a-z][a-z0-9_]{2,47}$/;

/**
 * The job type of a job no other one fits (AIV-P1-691, migration 0053): its competencies come from the description
 * alone. A catalogue entry like any other; an operator who archives it leaves the recruiter to choose a job type.
 */
export const FALLBACK_JOB_TYPE = 'other_role';

/** The job types Add a job and the sign-up pickers offer: every one not retired, in catalogue order. */
export const offeredJobTypes = (catalogue: CatalogueContent) => catalogue.jobTypes.filter(isOffered);

/**
 * What every job type picker lists (sign-up, hiring focus, marketing, the connector): the offered job types with their
 * English label, a deprecated one flagged so the picker says "Deprecated: choose its replacement"; archived ones are left out.
 */
export const jobTypeChoices = (catalogue: CatalogueContent) =>
  offeredJobTypes(catalogue).map((t) => ({
    key: t.key,
    label: t.label.en,
    evidence: t.evidence.en,
    deprecated: t.state === 'deprecated',
  }));

/**
 * A job type's name, retired ones too (an old job keeps its label); the key itself only for a key no version has.
 * shortcut: English only; pick the viewer's locale when the recruiter app ships in Arabic (AIV-P5-009).
 */
export const jobTypeLabel = (catalogue: CatalogueContent, key: string): string =>
  catalogue.jobTypes.find((t) => t.key === key)?.label.en ?? key;

/**
 * A job type's name with its family's, "AI and LLM engineering · Applied AI engineer" (AIV-P1-556); the role alone when
 * it has no family or shares its family's name ("Sales"). Archived families and roles too, so an old job keeps its label.
 */
export const roleLabel = (catalogue: CatalogueContent, key: string): string => {
  const role = catalogue.jobTypes.find((t) => t.key === key);
  const family = role?.family ? catalogue.families.find((f) => f.key === role.family) : undefined;
  const name = jobTypeLabel(catalogue, key);
  return family && nameKey(family.label.en) !== nameKey(name) ? `${family.label.en} · ${name}` : name;
};

/** A competency name compared without case or extra spaces, so the same skill is never listed twice. */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** One pack as one job type sees it: default suggestions, the rest of the pack, and regional hints in region order. */
export type PackForJobType = {
  readonly key: string;
  readonly label: Labels;
  readonly core: readonly CatalogueCompetency[];
  readonly more: readonly CatalogueCompetency[];
  readonly hints: readonly CatalogueHint[];
};

/**
 * The pack as one job type sees it, leaving out anything retired; null for an unknown or retired pack. A job type the
 * pack does not cover gets empty lists.
 */
export function packForJobType(catalogue: CatalogueContent, key: string, jobType: string): PackForJobType | null {
  const pack = catalogue.packs.find((p) => p.key === key && isOffered(p));
  if (!pack) return null;
  const regions = new Set(catalogue.regions.filter(isOffered).map((r) => r.key));
  const applies = pack.competencies.filter((c) => isOffered(c) && c.appliesTo.includes(jobType));
  return {
    key,
    label: pack.label,
    core: applies.filter((c) => c.core.includes(jobType)),
    more: applies.filter((c) => !c.core.includes(jobType)),
    hints: pack.hints.filter((h) => isOffered(h) && regions.has(h.region) && h.appliesTo.includes(jobType)),
  };
}

/**
 * Whether the catalogue places a competency in other job families only (AIV-P1-373): another job type's starter, or a
 * pack competency that does not apply to `jobType`, and none of this job type's own. A name the catalogue does not
 * know is not off-family: the description stated it and the recruiter reviews it.
 */
export function offFamily(catalogue: CatalogueContent, jobType: string, name: string): boolean {
  // The fallback has no family of its own to be outside: whatever its description states stays (AIV-P1-691).
  if (jobType === FALLBACK_JOB_TYPE) return false;
  const key = nameKey(name);
  const starters = (t: CatalogueJobType) => t.starterCompetencies.some((s) => nameKey(s) === key);
  const inPacks = (applies: (appliesTo: readonly string[]) => boolean) =>
    catalogue.packs.some((p) => p.competencies.some((c) => nameKey(c.name) === key && applies(c.appliesTo)));
  const own = catalogue.jobTypes.some((t) => t.key === jobType && starters(t)) || inPacks((a) => a.includes(jobType));
  return !own && (catalogue.jobTypes.some(starters) || inPacks(() => true));
}

/**
 * Whether a competency is named as one of the catalogue's regional hints, retired ones too, without case or extra spaces.
 * shortcut: a hint the recruiter renamed is no longer recognised; store the hint's region if a rubric editor shows that
 * renaming is used to make one mandatory.
 */
export const isRegionalHint = (catalogue: CatalogueContent, name: string): boolean =>
  catalogue.packs.some((p) => p.hints.some((h) => nameKey(h.name) === nameKey(name)));

/** Whether every job type's code anchors name one of its starters and hold levels 1, 3 and 5 (checked at publish). */
export const validCodeAnchors = (jobTypes: readonly CatalogueJobType[]): boolean =>
  jobTypes.every((t) =>
    Object.entries(t.codeAnchors).every(
      ([name, anchors]) =>
        t.starterCompetencies.some((s) => nameKey(s) === nameKey(name)) && codeAnchorsSchema.safeParse(anchors).success,
    ),
  );

/**
 * The code anchors of a rubric competency: those its job type gives a starter of that name, in the catalogue version
 * the rubric was seeded from; null when there are none (a competency the recruiter named otherwise, most job types).
 */
export const codeAnchorsOf = (jobType: CatalogueJobType | undefined, name: string): CodeAnchors | null =>
  Object.entries(jobType?.codeAnchors ?? {}).find(([n]) => nameKey(n) === nameKey(name))?.[1] ?? null;

/**
 * What a reviewer and the evidence mapping read about one rubric competency (AIV-P1-557): the catalogue's level
 * descriptions and indicators for it, and its job type's code anchors. Guidance only: no score reads it, the level of a
 * link is capped and scored by code (evidence guardLinks, assessment assess).
 */
export type CompetencyGuide = {
  /** Null when the catalogue has no pack competency of that name (a competency the recruiter named). */
  readonly levels: LevelDescriptions | null;
  readonly indicators: readonly string[];
  readonly negativeIndicators: readonly string[];
  /** Null when its job type gives the competency none: the guide then names "No code anchors yet". */
  readonly anchors: CodeAnchors | null;
};

/**
 * The guide of a rubric competency in the catalogue version it was seeded from: its pack's competency (or regional hint)
 * of that name, and its job type's code anchors; null when it has neither.
 */
export function competencyGuide(
  catalogue: CatalogueContent,
  jobType: string,
  packKey: string | null,
  name: string,
): CompetencyGuide | null {
  const pack = packKey === null ? undefined : catalogue.packs.find((p) => p.key === packKey);
  const entry = [...(pack?.competencies ?? []), ...(pack?.hints ?? [])].find((c) => nameKey(c.name) === nameKey(name));
  const anchors = codeAnchorsOf(
    catalogue.jobTypes.find((t) => t.key === jobType),
    name,
  );
  if (!entry && !anchors) return null;
  return {
    levels: entry?.levels ?? null,
    indicators: entry?.indicators ?? [],
    negativeIndicators: entry?.negativeIndicators ?? [],
    anchors,
  };
}
