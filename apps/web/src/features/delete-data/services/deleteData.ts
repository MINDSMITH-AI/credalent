'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { confirmCandidateDeletion } from '@/server/people';
import { publicEntry } from '@/server/publicEntry';
import { deleteCode, type DeleteRequestResult } from '../domain/deleteData.ts';
import { deleteDataAllowed } from './limit.ts';
import { verifyDeleteLink } from './verifyDeleteLink.ts';

/**
 * "Ask us to delete my data" (AIV-P2-090), confirmed by the emailed code (AIV-P1-408): the right code records the
 * candidate's deletion request once, in the link's workspace, audited as the candidate. Nothing about the candidate,
 * the token or the code reaches a log (AGENTS.md 1.2).
 */
export const requestDataDeletion = publicEntry(
  "the signed link's token and the code emailed to the address on file are the only credentials: it records a request for its own candidate, in its own workspace",
  async (token: unknown, code: unknown): Promise<DeleteRequestResult> => {
    if (!(await deleteDataAllowed())) return 'limited';
    // SAFETY: mutation check: skip the signature check -> deleteData.test.ts "A changed link is refused" failed
    const ids = verifyDeleteLink(token);
    if (!ids) return 'invalid';
    const parsed = deleteCode.safeParse(code);
    if (!parsed.success) return 'wrong';
    try {
      const outcome = await confirmCandidateDeletion(ids.workspaceId, ids.candidateId, parsed.data);
      return outcome === 'expired' ? 'codeExpired' : outcome;
    } catch (error) {
      unstable_rethrow(error);
      log.warn(
        { area: 'delete-data', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'deletion request not recorded',
      );
      return 'failed';
    }
  },
);
