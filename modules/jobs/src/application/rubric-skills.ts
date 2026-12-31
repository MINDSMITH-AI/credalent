import type { WorkspaceContext } from '@credalent/workspaces';
import { normaliseAlias } from '../domain/skills.ts';
import { nameKey, type CatalogueVersion } from '../domain/catalogue.ts';
import { JobError, type Competency, type RubricVersion } from '../domain/job.ts';
import {
  assertValidSkillRequirements,
  diffSkillUpgrade,
  snapshotOf,
  type ResolvedSkill,
  type SkillChange,
  type SkillRequirement,
  type SkillSnapshot,
  type StoredSkillRequirement,
} from '../domain/rubric-skills.ts';
import type { SkillCategory } from '../domain/skills.ts';

// Skill requirements of a rubric version (AIV-P1-560): the checks, the snapshot an approval pins and the reads, used by
// the jobs use cases. Nothing here scores a skill (AIV-P1-563).

export type SkillStore = {
  skills(workspaceId: string, versionId: string): Promise<StoredSkillRequirement[]>;
  /** Replaces the version's requirements (positions in list order); their snapshots are null. */
  replaceSkills(workspaceId: string, versionId: string, list: readonly SkillRequirement[]): Promise<void>;
  /** Writes each skill's snapshot, by skill key; only on a version not yet approved. */
  setSkillSnapshots(
    workspaceId: string,
    versionId: string,
    snapshots: ReadonlyMap<string, SkillSnapshot>,
  ): Promise<void>;
};

/** The platform's skills at `catalogue` with the workspace's definitions on top, and the library revision they stand at. */
export type SkillLibraryPort = (
  ctx: WorkspaceContext,
  catalogue: CatalogueVersion,
) => Promise<{ revision: number | null; skills: ResolvedSkill[] }>;

export const withoutSnapshot = ({ snapshot: _snapshot, ...r }: StoredSkillRequirement): SkillRequirement => r;

/** Whether two sets name the same skills with the same competencies, level, type and weight, in order. */
export const sameRequirements = (a: readonly SkillRequirement[], b: readonly SkillRequirement[]) =>
  JSON.stringify(a.map(normal)) === JSON.stringify(b.map(normal));
const normal = (r: SkillRequirement) => [
  r.skillKey,
  r.source,
  r.competencies.map(nameKey).toSorted(),
  r.levelNeeded,
  r.type,
  r.weightPercent,
];

/**
 * Throws unless `requirements` are valid for a rubric holding `competencies`; reads the library only when there are
 * any, so a rubric without skills costs no read. `kept` is the version's latest stored set: a skill it holds that the
 * catalogue has since retired may stay.
 */
export async function checkSkills(
  ctx: WorkspaceContext,
  library: SkillLibraryPort,
  catalogue: CatalogueVersion,
  requirements: readonly SkillRequirement[],
  competencies: readonly Pick<Competency, 'name'>[],
  kept: readonly SkillRequirement[],
): Promise<void> {
  if (requirements.length === 0) return;
  const { skills } = await library(ctx, catalogue);
  assertValidSkillRequirements(
    requirements,
    competencies.map((c) => c.name),
    skills,
    kept,
  );
}

/** One line a person reads in the audit log: "vector_search/4=Vector search; reranking/3=Reranking". Names are master data. */
const summary = (
  rows: readonly { skillKey: string; levelNeeded: number }[],
  snapshots: ReadonlyMap<string, SkillSnapshot>,
) => rows.map((r) => `${r.skillKey}/${r.levelNeeded}=${snapshots.get(r.skillKey)?.name ?? r.skillKey}`).join('; ');

/**
 * Pins the skills of `version`, about to be approved: each requirement's snapshot, taken from the library at the
 * catalogue version the rubric was saved against, written while the version is still open (an approved one is frozen).
 * `JobError('skill_unknown')` when a skill has left the library since the save. Null when it requires none.
 */
export async function snapshotSkills(
  ctx: WorkspaceContext,
  store: SkillStore,
  library: SkillLibraryPort,
  catalogue: CatalogueVersion,
  version: Pick<RubricVersion, 'id'>,
) {
  const required = await store.skills(ctx.workspaceId, version.id);
  if (required.length === 0) return null;
  const { revision, skills } = await library(ctx, catalogue);
  const snapshots = new Map<string, SkillSnapshot>();
  for (const r of required) {
    const found = skills.find((s) => s.key === r.skillKey && s.source === r.source);
    if (!found) throw new JobError('skill_unknown');
    const others = new Set(
      skills
        .filter((s) => s.offered && s !== found)
        .flatMap((s) => [s.name, ...s.aliases])
        .map(normaliseAlias),
    );
    const ambiguous = [found.name, ...found.aliases].filter((n) => others.has(normaliseAlias(n)));
    const links =
      found.source === 'platform'
        ? (catalogue.skills
            .find((s) => s.key === found.key)
            ?.links.filter((l) => r.competencies.some((n) => nameKey(n) === nameKey(l.competency))) ?? [])
        : [];
    snapshots.set(r.skillKey, {
      ...snapshotOf(found, r.levelNeeded),
      evaluation: { aliases: found.aliases, levels: found.levels, ambiguous, links },
    });
  }
  await store.setSkillSnapshots(ctx.workspaceId, version.id, snapshots);
  return {
    count: required.length,
    libraryRevision: revision,
    catalogueVersion: catalogue.version,
    summary: summary(required, snapshots),
  };
}

/** A required skill as the rubric page shows it: what was pinned for an approved version, the library's for an open one. */
export type RubricSkillView = SkillRequirement & {
  name: string;
  /** The other names it is known by; empty where the version pinned none. */
  aliases: readonly string[];
  category: SkillCategory;
  /** The description of the required level; '' when there is none. */
  levelText: string;
  /** True for an approved or superseded version: the name and text are the snapshot's, never today's master data. */
  pinned: boolean;
};

export type RubricVersionSkills = {
  versionId: string;
  skills: RubricSkillView[];
  /** The catalogue version and library revision the version is pinned to; the revision is null before approval. */
  catalogueVersion: number | null;
  libraryRevision: number | null;
};

/** The skills of `version` as shown. Approved and superseded versions read their snapshot only, never live master data. */
export async function viewSkills(
  ctx: WorkspaceContext,
  store: SkillStore,
  library: SkillLibraryPort,
  latest: CatalogueVersion,
  version: Pick<RubricVersion, 'id' | 'status' | 'catalogueVersion' | 'libraryRevision'>,
): Promise<RubricVersionSkills> {
  const required = await store.skills(ctx.workspaceId, version.id);
  const pinned = version.status === 'approved' || version.status === 'superseded';
  const live = required.length > 0 && !pinned ? (await library(ctx, latest)).skills : [];
  return {
    versionId: version.id,
    catalogueVersion: version.catalogueVersion,
    libraryRevision: version.libraryRevision ?? null,
    skills: required.map((r) => {
      const found = live.find((s) => s.key === r.skillKey && s.source === r.source);
      const shown: SkillSnapshot | null = pinned ? r.snapshot : found ? snapshotOf(found, r.levelNeeded) : null;
      return {
        ...withoutSnapshot(r),
        name: shown?.name ?? r.skillKey,
        aliases: (pinned ? r.snapshot?.evaluation?.aliases : found?.aliases) ?? [],
        category: shown?.category ?? 'technical',
        levelText: shown?.levelText ?? '',
        pinned,
      };
    }),
  };
}

export type SkillUpgradePreview = { fromVersion: number; toVersion: number; changes: SkillChange[] };

/** What moving the approved version's skills to `latest` changes, or null when it holds none or is already there. */
export async function skillUpgradePreview(
  ctx: WorkspaceContext,
  store: SkillStore,
  library: SkillLibraryPort,
  catalogueAt: (version: number) => Promise<CatalogueVersion>,
  latest: CatalogueVersion,
  approved: Pick<RubricVersion, 'id' | 'catalogueVersion'>,
  competencies: readonly Pick<Competency, 'name'>[],
): Promise<SkillUpgradePreview | null> {
  const from = approved.catalogueVersion;
  const required = await store.skills(ctx.workspaceId, approved.id);
  if (from === null || from >= latest.version || required.length === 0) return null;
  const old = await catalogueAt(from);
  return {
    fromVersion: from,
    toVersion: latest.version,
    changes: diffSkillUpgrade({
      required,
      competencies: competencies.map((c) => c.name),
      before: new Set(old.skills.filter((s) => s.state === 'published' || s.state === 'deprecated').map((s) => s.key)),
      after: (await library(ctx, latest)).skills,
    }),
  };
}
