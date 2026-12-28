'use server';

import { InterviewError, JobOutOfReachError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import { getInterviews } from '@/server/interviews';
import { inActiveWorkspace } from '@/server/workspace';
import { saveDraftInput, type SaveOutcome } from '../domain/scorecard.ts';

/**
 * Saves the member's scorecard draft (AIV-P2-004). It changes no score, stage or status, and calls no model: the
 * assessment changes only when a scorecard is submitted (AIV-P2-006). The interviews module authorises on the stored
 * interview's job: only its interviewer, holding a grant on that job, or a workspace admin; anyone else gets the 403
 * page and nothing is stored. A malformed input, or an interview the workspace does not have, is not found.
 * A closed job opens its page, which says the changes were not saved (AIV-P1-766).
 * 'gone' when the page showed the member's own scorecard and they no longer reach its job (AIV-P1-710); one that is not
 * theirs stays the plain 403, which does not say whether its job is out of reach.
 * 'submitted' when the interview is completed, 'closed' when it is cancelled, 'newInterviewer' when it went to someone
 * else since the page was opened (AIV-P2-213); false when the save failed otherwise:
 * the form says so and keeps the text.
 */
export async function saveScorecardDraft(input: unknown): Promise<SaveOutcome> {
  const parsed = saveDraftInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, draft, interviewerUserId } = parsed.data;
  try {
    const result = await inActiveWorkspace(async (ctx): Promise<SaveOutcome> => {
      try {
        await getInterviews().saveScorecardDraft(ctx, interviewId, draft, interviewerUserId);
        return true;
      } catch (error) {
        // Told apart here: outside, every refusal is the same 403.
        if (error instanceof JobOutOfReachError) return 'gone';
        throw error;
      }
    }, SCORECARD_LOST);
    if (!result) forbidden();
    return result.value;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InterviewError && error.code === 'interview_not_found') notFound();
    // Submitted (AIV-P2-006) or cancelled since the page loaded: the form says which instead of "try again".
    if (error instanceof InterviewError && error.code === 'scorecard_submitted') return 'submitted';
    if (error instanceof InterviewError && error.code === 'scorecard_closed') return 'closed';
    if (error instanceof InterviewError && error.code === 'interviewer_changed') return 'newInterviewer';
    // The name only: an error's detail could repeat a note about the candidate (AGENTS.md 1.2).
    log.warn(
      { area: 'scorecard', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'save scorecard draft failed',
    );
    return false;
  }
}
