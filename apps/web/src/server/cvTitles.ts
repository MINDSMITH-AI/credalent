import 'server-only';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { recruits, type WorkspaceContext } from '@credalent/workspaces';
import { fileTitle } from '@/features/evidence-profile/domain/fileTitle.ts';
import { getFiles } from './files';

/**
 * A title for each unnamed applicant whose CV is not read yet, from its file's name with everything about the person left
 * out (AIV-P1-705), by person id; no entry when nothing safe is left. The file's name itself goes nowhere: not to the
 * page, a URL or a log (AGENTS.md 1.2). Admins and recruiters only (`file.upload`), as the ranking's file names are; the
 * files module narrows them for a recruiter in a group (AIV-P2-219).
 */
export async function cvTitles(
  ctx: WorkspaceContext,
  people: readonly {
    personId: string;
    displayName: string | null;
    fileId: string | null | undefined;
    jobTitle: string;
  }[],
): Promise<Map<string, string>> {
  const unnamed = people.flatMap(({ fileId, ...p }) =>
    fileId && p.displayName === UNNAMED_APPLICANT ? [{ ...p, fileId }] : [],
  );
  const files = recruits(ctx.role) && unnamed.length ? getFiles()?.files : undefined;
  if (!files) return new Map();
  const names = await files.fileNames(
    ctx,
    unnamed.map((p) => p.fileId),
  );
  return new Map(
    unnamed.flatMap(({ personId, fileId, jobTitle }) => {
      const title = fileTitle(names.get(fileId) ?? '', jobTitle);
      return title ? [[personId, title] as const] : [];
    }),
  );
}
