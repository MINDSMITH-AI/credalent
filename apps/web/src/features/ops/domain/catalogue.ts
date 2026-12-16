// The read-only catalogue view (AIV-P5-015): the published catalogue's job types and domain packs. Pure (ADR-003).
import { codeAnchorsOf, packForJobType, type CatalogueVersion } from '@credalent/jobs';

/**
 * Every job type, and every pack split by the job types it covers (a job type with no competency is left
 * out).
 */
export function catalogueView(catalogue: CatalogueVersion) {
  return {
    jobTypes: {
      version: catalogue.version,
      entries: catalogue.jobTypes.map((t) => ({
        key: t.key,
        label: t.label.en,
        evidence: t.evidence.en,
        starterCompetencies: t.starterCompetencies,
        /** The starters that have code anchors; the rest read "No code anchors yet". */
        anchored: t.starterCompetencies.filter((name) => codeAnchorsOf(t, name)),
      })),
    },
    domainPacks: {
      version: catalogue.version,
      packs: catalogue.packs.map((pack) => ({
        key: pack.key,
        label: pack.label.en,
        jobTypes: catalogue.jobTypes.flatMap((jobType) => {
          const forJobType = packForJobType(catalogue, pack.key, jobType.key);
          if (!forJobType) return [];
          const { core, more } = forJobType;
          const count = core.length + more.length;
          if (!count) return [];
          return [
            {
              jobType: jobType.key,
              label: jobType.label.en,
              count,
              core,
              more,
            },
          ];
        }),
      })),
    },
  };
}

export type CatalogueView = ReturnType<typeof catalogueView>;
