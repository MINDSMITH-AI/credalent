'use server';

import { CandidateError, type ArchiveBlock } from '@credalent/candidates';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { getCandidates } from '@/server/people';
import { jobOfPeople } from '@/server/reachJob';
import type { WorkspaceContext } from '@credalent/workspaces';
import { workspaceAction } from '@/server/workspace';
import { archiveSchema, previewArchiveSchema, type ArchiveRequest } from '../domain/archive.ts';

// AIV-P2-140: archive and restore from Candidates and the profile. `candidate.archive` is workspace-wide: admins and
// recruiters; a hiring owner or interviewer gets the 403 page before anything is read, and the candidates module checks
// again. The reason is a person's free text about a candidate: it stays in the body and the database, never in a log.
// SAFETY: mutation check: replaced workspaceAction's authorize with a no-op -> archivePeople.test.ts "403" failed
// A recruiter in a group names a job of theirs the people are on (ADR-029 point 11), and the candidates module refuses
// anyone also on a job they do not see: that is an admin's to do, said as `askAdmin`, with no job named.

const resource = (ctx: WorkspaceContext, { personIds }: { personIds: string[] }) => jobOfPeople(ctx, personIds);

/** Runs the action; "Ask an admin to do this." comes back as `askAdmin` in place of a result, with nothing changed. */
async function orAskAdmin<T>(work: Promise<T>): Promise<T | { askAdmin: true }> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof CandidateError && error.code === 'ask_admin') return { askAdmin: true };
    throw error;
  }
}

const preview = workspaceAction(
  'candidate.archive',
  (ctx, { personIds }: { personIds: string[] }): Promise<{ personId: string; block: ArchiveBlock }[]> =>
    getCandidates().previewArchive(ctx, personIds),
  { input: previewArchiveSchema, resource },
);

/** Who of the chosen people cannot be archived now, and why. Writes nothing. */
export async function previewArchive(input: { personIds: string[] }) {
  return orAskAdmin(preview(input));
}

const archive = workspaceAction(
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
  { input: archiveSchema, resource },
);

/** Archives each chosen person the server lets through, checked again now; names who it refused. */
export async function archivePeople(input: ArchiveRequest) {
  return orAskAdmin(archive(input));
}

const restore = workspaceAction(
  'candidate.archive',
  async (ctx, input: ArchiveRequest) => {
    const result = await getCandidates().restorePeople(ctx, input);
    log.info({ area: 'candidates', 'credalent.candidates.restored': result.restored.length }, 'people restored');
    revalidatePath('/app', 'layout');
    return result;
  },
  { input: archiveSchema, resource },
);

export async function restorePeople(input: ArchiveRequest) {
  return orAskAdmin(restore(input));
}
