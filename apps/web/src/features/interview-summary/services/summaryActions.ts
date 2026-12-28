'use server';

import { InterviewError, summaryTextSchema, type ScorecardDraft } from '@credalent/interviews';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import { getInterviews } from '@/server/interviews';
import { getTeams } from '@/server/teams';
import { inActiveWorkspace } from '@/server/workspace';
import {
  declineInput,
  errorKey,
  fillInput,
  speakerInput,
  submitInput,
  type SummaryErrorKey,
  type SummaryOutcome,
  type SummaryPanel,
} from '../domain/summary.ts';
import { keepInput } from '../domain/transcript.ts';
import { panelOf } from './loadSummary.ts';

// The meeting-summary panel's actions (AIV-P1-115, AIV-P2-097). The interviews module authorises each on the stored
// interview's job: who holds its scorecard (its interviewer or an admin); anyone else gets the 403 page and nothing is
// stored or filled. An interview or summary the workspace does not have, or a malformed input, is not found.

const NOT_FOUND = ['interview_not_found', 'summary_not_found'];

/** Runs `fn` in the member's workspace; a refusal the panel has words for comes back as its key. */
async function run<T>(
  what: string,
  fn: (ctx: WorkspaceContext) => Promise<T>,
  closedPage?: string,
): Promise<T | { error: SummaryErrorKey }> {
  try {
    const result = await inActiveWorkspace(fn, closedPage);
    if (!result) forbidden();
    return result.value;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InterviewError) {
      if (NOT_FOUND.includes(error.code)) notFound();
      return { error: errorKey(error.code) };
    }
    // The name only: an error's detail could repeat the summary or a reason (AGENTS.md 1.2).
    log.warn(
      { area: 'interview-summary', 'error.type': error instanceof Error ? error.name : 'unknown' },
      `${what} failed`,
    );
    return { error: 'failed' };
  }
}

/** The panel after an action, read in the same transaction so the browser shows what was stored. */
const panelAfter = async (ctx: WorkspaceContext, interviewId: string): Promise<SummaryOutcome> => {
  const panel = await panelOf(ctx, interviewId);
  return panel ? { panel } : { error: 'failed' };
};

/**
 * Stores the pasted summary and queues its analysis on the worker. It changes no score, evidence or stage: the worker
 * only proposes, and nothing is filled until a person confirms (AGENTS.md 1.5).
 */
export async function submitSummary(input: unknown): Promise<SummaryOutcome> {
  const parsed = submitInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, text } = parsed.data;
  const checked = summaryTextSchema.safeParse(text);
  if (!checked.success) return { error: errorKey(checked.error.issues[0]?.message ?? '') };
  return run('submit meeting summary', async (ctx) => {
    await getInterviews().submitMeetingSummary(ctx, interviewId, checked.data);
    return panelAfter(ctx, interviewId);
  });
}

/**
 * Keeps the uploaded transcript by speaker and time (AIV-P2-099): roles and lines only, never a speaker label, and
 * queues its analysis by line (AIV-P2-101), in one transaction. Only with the candidate's consent; refused for anyone
 * but who holds the scorecard. It changes no score or draft: the worker only proposes.
 */
export async function keepTranscript(input: unknown): Promise<SummaryOutcome> {
  const parsed = keepInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, lines } = parsed.data;
  return run('keep transcript', async (ctx) => {
    await getInterviews().storeTranscript(ctx, interviewId, lines);
    await getInterviews().submitTranscriptSummary(ctx, interviewId);
    return panelAfter(ctx, interviewId);
  });
}

const interviewIn = (input: unknown) => {
  const parsed = z.uuid().safeParse(input);
  if (!parsed.success) notFound();
  return parsed.data;
};

/** "Get the Teams transcript" (AIV-P2-100): asks the worker; nothing is asked of Microsoft without the candidate's consent. */
export async function fetchTranscript(input: unknown): Promise<SummaryOutcome> {
  const interviewId = interviewIn(input);
  return run('ask for the teams transcript', async (ctx) => {
    await getTeams().requestTeamsTranscript(ctx, interviewId);
    return panelAfter(ctx, interviewId);
  });
}

/** After "End interview and review": the transcript is fetched by itself fifteen minutes later, when it can be. */
export async function followTranscript(input: unknown): Promise<void> {
  const interviewId = interviewIn(input);
  if (!getTeams().available) return;
  await run('follow the teams transcript', (ctx) => getTeams().followTeamsTranscript(ctx, interviewId));
}

/** Queues the analysis of the transcript as it is kept (AIV-P2-101): it only proposes, as an uploaded one. */
export async function analyseTranscript(input: unknown): Promise<SummaryOutcome> {
  const interviewId = interviewIn(input);
  return run('analyse the teams transcript', async (ctx) => {
    await getInterviews().submitTranscriptSummary(ctx, interviewId, 'teams');
    return panelAfter(ctx, interviewId);
  });
}

/** Says which numbered speaker is the candidate, then queues the analysis, in one transaction, as an upload's "Keep". */
export async function nameCandidate(input: unknown): Promise<SummaryOutcome> {
  const parsed = speakerInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, speaker } = parsed.data;
  return run('name the transcript candidate', async (ctx) => {
    await getTeams().nameTranscriptCandidate(ctx, interviewId, speaker);
    await getInterviews().submitTranscriptSummary(ctx, interviewId, 'teams');
    return panelAfter(ctx, interviewId);
  });
}

/** The panel as it is now: the page asks again while the worker analyses. Null for a member who may not see it. */
export async function refreshSummary(input: unknown): Promise<SummaryOutcome | null> {
  const interviewId = z.uuid().safeParse(input);
  if (!interviewId.success) notFound();
  return run('refresh meeting summary', async (ctx) => {
    const panel = await panelOf(ctx, interviewId.data);
    return panel && { panel };
  });
}

/**
 * Writes the ticked proposals into the interviewer's scorecard draft (AIV-P2-097) and answers the draft as stored with
 * the panel; the draft is null when the summary was already decided, and nothing was written. It changes no score, evidence or stage: the scorecard submit is what scores (AGENTS.md 1.5).
 */
export async function fillScorecard(
  input: unknown,
): Promise<{ panel: SummaryPanel; draft: ScorecardDraft | null } | { error: SummaryErrorKey }> {
  const parsed = fillInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, summaryId, competencyIds, interviewerUserId } = parsed.data;
  return run(
    'fill scorecard from meeting summary',
    async (ctx) => {
      const draft = await getInterviews()
        .fillScorecardFromSummary(ctx, summaryId, competencyIds, interviewerUserId)
        .catch((error: unknown) => {
          // Already decided (a fill in another tab, or a decline): show the panel as stored and leave the form alone.
          // Thrown before anything is written, so the transaction is still good to read in.
          if (!(error instanceof InterviewError && error.code === 'summary_decided')) throw error;
          return null;
        });
      const after = await panelAfter(ctx, interviewId);
      return 'panel' in after ? { ...after, draft } : after;
    },
    SCORECARD_LOST,
  );
}

/** Declines every proposal: nothing is filled and the summary stays on the interview. */
export async function declineSummary(input: unknown): Promise<SummaryOutcome> {
  const parsed = declineInput.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, summaryId } = parsed.data;
  return run('decline meeting summary', async (ctx) => {
    await getInterviews().declineSummaryProposals(ctx, summaryId);
    return panelAfter(ctx, interviewId);
  });
}
