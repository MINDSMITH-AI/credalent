// Where each catalogue definition is used (AIV-P1-555, ADR-012 point 6): counts only, never a workspace, job or
// candidate. Pure: the reads count per workspace; this adds them up.
import { nameKey, type CatalogueContent } from './catalogue.ts';

/** What one workspace's jobs use, by the catalogue's own keys: job type key, pack key, or `competencyUseKey`. */
export type WorkspaceUse = {
  readonly jobTypes: Readonly<Record<string, number>>;
  readonly packs: Readonly<Record<string, number>>;
  readonly competencies: Readonly<Record<string, number>>;
};

/** Workspaces and jobs that use one definition. */
export type Use = { readonly workspaces: number; readonly jobs: number };
export type CatalogueUse = {
  readonly jobTypes: Readonly<Record<string, Use>>;
  readonly packs: Readonly<Record<string, Use>>;
  readonly competencies: Readonly<Record<string, Use>>;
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
 * definitions come out: a competency a recruiter renamed in a rubric matches none, so no workspace wording leaves.
 */
export function mergeUse(perWorkspace: readonly WorkspaceUse[], catalogue: CatalogueContent): CatalogueUse {
  const total = { jobTypes: {}, packs: {}, competencies: {} } as {
    jobTypes: Record<string, Use>;
    packs: Record<string, Use>;
    competencies: Record<string, Use>;
  };
  for (const w of perWorkspace) {
    add(total.jobTypes, w.jobTypes);
    add(total.packs, w.packs);
    add(total.competencies, w.competencies);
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
