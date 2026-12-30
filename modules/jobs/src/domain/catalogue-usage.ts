// Where each catalogue definition is used (AIV-P1-555, ADR-012 point 6): counts only, never a workspace, job or
// candidate. Pure: the reads count per workspace; this adds them up.
import { nameKey, type CatalogueContent, type CatalogueVersion } from './catalogue.ts';

/** What one workspace's jobs use, by the catalogue's own keys: job type key, pack key, or `competencyUseKey`. */
export type WorkspaceUse = {
  readonly jobTypes: Readonly<Record<string, number>>;
  readonly packs: Readonly<Record<string, number>>;
  readonly competencies: Readonly<Record<string, number>>;
  /** Jobs whose rubric requires the platform skill, by its key. */
  readonly skills: Readonly<Record<string, number>>;
  /** Jobs whose rubric holds a competency of that name outside any pack, by `nameKey`: rubrics keep no catalogue key. */
  readonly platformCompetencies: Readonly<Record<string, number>>;
};

/** Workspaces and jobs that use one definition. */
export type Use = { readonly workspaces: number; readonly jobs: number };
export type CatalogueUse = {
  readonly jobTypes: Readonly<Record<string, Use>>;
  readonly packs: Readonly<Record<string, Use>>;
  readonly competencies: Readonly<Record<string, Use>>;
  /** These three by the catalogue's own key. */
  readonly skills: Readonly<Record<string, Use>>;
  readonly platformCompetencies: Readonly<Record<string, Use>>;
  readonly families: Readonly<Record<string, Use>>;
};

/** A pack competency's key in `WorkspaceUse`: its pack and its name without case or extra spaces. */
export const competencyUseKey = (packKey: string, name: string) => `${packKey}:${nameKey(name)}`;

const add = (total: Record<string, Use>, counts: Readonly<Record<string, number>>) => {
  for (const [key, jobs] of Object.entries(counts)) {
    if (jobs <= 0) continue;
    const before = total[key] ?? { workspaces: 0, jobs: 0 };
    total[key] = { workspaces: before.workspaces + 1, jobs: before.jobs + jobs };
  }
};

const known = <V>(counts: Record<string, V>, keys: readonly string[]) =>
  Object.fromEntries(keys.flatMap((k) => (counts[k] ? [[k, counts[k]]] : [])));

/**
 * Adds up each workspace's counts: a workspace counts once per definition, its jobs by number. Only the catalogue's own
 * definitions come out: a competency a recruiter renamed in a rubric matches none, so no workspace wording leaves. A
 * family's jobs are its job types' jobs (a job has one job type).
 * shortcut: a platform competency is matched by its current name, as a kit competency is, so jobs seeded before a rename
 * are not counted; keep the catalogue key on the rubric's competency when operators rename them often.
 */
export function mergeUse(
  perWorkspace: readonly WorkspaceUse[],
  catalogue: CatalogueContent & Pick<CatalogueVersion, 'skills'>,
): CatalogueUse {
  const total = {
    jobTypes: {},
    packs: {},
    competencies: {},
    skills: {},
    platformCompetencies: {},
    families: {},
  } as Record<keyof CatalogueUse, Record<string, Use>>;
  for (const w of perWorkspace) {
    add(total.jobTypes, w.jobTypes);
    add(total.packs, w.packs);
    add(total.competencies, w.competencies);
    add(total.skills, w.skills);
    add(
      total.platformCompetencies,
      Object.fromEntries(catalogue.competencies.map((c) => [c.key, w.platformCompetencies[nameKey(c.name)] ?? 0])),
    );
    add(
      total.families,
      Object.fromEntries(
        catalogue.families.map((f) => [
          f.key,
          catalogue.jobTypes.filter((t) => t.family === f.key).reduce((n, t) => n + (w.jobTypes[t.key] ?? 0), 0),
        ]),
      ),
    );
  }
  return {
    jobTypes: known(
      total.jobTypes,
      catalogue.jobTypes.map((t) => t.key),
    ),
    packs: known(
      total.packs,
      catalogue.packs.map((p) => p.key),
    ),
    competencies: known(
      total.competencies,
      catalogue.packs.flatMap((p) => p.competencies.map((c) => competencyUseKey(p.key, c.name))),
    ),
    skills: known(
      total.skills,
      catalogue.skills.map((k) => k.key),
    ),
    platformCompetencies: total.platformCompetencies,
    families: total.families,
  };
}

export const NO_USE: Use = { workspaces: 0, jobs: 0 };

const live = <T extends { state: string }>(list: readonly T[]) => list.filter((e) => e.state !== 'archived');

/** How many definitions rest on another: competencies and hints applying to a job type, a pack's own, a region's hints. */
export function dependents(
  catalogue: CatalogueContent,
  of: { kind: 'jobType'; key: string } | { kind: 'pack'; key: string } | { kind: 'region'; key: string },
): number {
  if (of.kind === 'jobType')
    return catalogue.packs.reduce(
      (n, p) => n + live([...p.competencies, ...p.hints]).filter((e) => e.appliesTo.includes(of.key)).length,
      0,
    );
  if (of.kind === 'region')
    return catalogue.packs.reduce((n, p) => n + live(p.hints).filter((h) => h.region === of.key).length, 0);
  const pack = catalogue.packs.find((p) => p.key === of.key);
  return pack ? live(pack.competencies).length + live(pack.hints).length : 0;
}
