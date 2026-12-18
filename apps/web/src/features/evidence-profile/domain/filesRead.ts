import type { AuthorshipCheckView } from '@credalent/evidence';

/** One repository's "Files read" for the job's competencies with code anchors (AIV-P1-193). */
export type FilesRead = {
  sourceId: string;
  repository: string;
  /** The commit the files were read at, shortened as GitHub shows it. */
  commit: string;
  competencies: { competencyId: string; name: string; read: string[]; eligible: number }[];
};

/** The files each read repository chose for this job's competencies (`names`, by id); repositories with none are left out. */
export const filesReadOf = (
  checks: readonly Pick<AuthorshipCheckView, 'sourceId' | 'repository' | 'codeSelection'>[],
  names: ReadonlyMap<string, string>,
): FilesRead[] =>
  checks.flatMap(({ sourceId, repository, codeSelection }) => {
    const competencies = (codeSelection?.competencies ?? []).flatMap(({ competencyId, read, skipped }) => {
      const name = names.get(competencyId);
      return name === undefined ? [] : [{ competencyId, name, read, eligible: read.length + skipped }];
    });
    return codeSelection && competencies.length
      ? [{ sourceId, repository, commit: codeSelection.commitSha.slice(0, 7), competencies }]
      : [];
  });
