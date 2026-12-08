'use server';

import type { ArchiveBlock } from '@credalent/candidates';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { getCandidates } from '@/server/people';
import { workspaceAction } from '@/server/workspace';
import { archiveSchema, previewArchiveSchema, type ArchiveRequest } from '../domain/archive.ts';

// AIV-P2-140: archive and restore from Candidates and the profile. `candidate.archive` is workspace-wide: admins and
// recruiters; a hiring owner or interviewer gets the 403 page before anything is read, and the candidates module checks
// again. The reason is a person's free text about a candidate: it stays in the body and the database, never in a log.
// SAFETY: mutation check: replaced workspaceAction's authorize with a no-op -> archivePeople.test.ts "403" failed

/** Who of the chosen people cannot be archived now, and why. Writes nothing. */
export const previewArchive = workspaceAction(
  'candidate.archive',
  (ctx, { personIds }: { personIds: string[] }): Promise<{ personId: string; block: ArchiveBlock }[]> =>
    getCandidates().previewArchive(ctx, personIds),
  { input: previewArchiveSchema },
);

/** Archives each chosen person the server lets through, checked again now; names who it refused. */
export const archivePeople = workspaceAction(
  'candidate.archive',
  async (ctx, input: ArchiveRequest) => {
    const result = await getCandidates().archivePeople(ctx, input);
    log.info(
      {
        area: 'candidates',
        'credalent.candidates.archived': result.archived.length,
        'credalent.candidates.refused': result.blocked.length,
      },
      'people archived',
    );
    // The Inbox and its count, the live view, All people and the rankings all read the archive state.
    revalidatePath('/app', 'layout');
    return result;
  },
  { input: archiveSchema },
);

export const restorePeople = workspaceAction(
  'candidate.archive',
  async (ctx, input: ArchiveRequest) => {
    const result = await getCandidates().restorePeople(ctx, input);
    log.info({ area: 'candidates', 'credalent.candidates.restored': result.restored.length }, 'people restored');
    revalidatePath('/app', 'layout');
    return result;
  },
  { input: archiveSchema },
);
