import { recording } from '../domain/pack.ts';
import 'server-only';
import { calendarDate, undoable, UNDO_MS, PackError } from '@credalent/decisions';
import { chosenOrDecided, IntakeError } from '@credalent/intake';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { forbidden } from 'next/navigation';
import { z } from 'zod';
import { liveRows, toCandidateRows } from '@/features/ranking/domain/ranking.ts';
import { assessedResults } from '@/features/evidence-profile/domain/cvStatus.ts';
import { assessedRows } from '@/features/ranking/domain/simple.ts';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { outboundOn } from '@/server/notifications';
import { survivorsOf } from '@/server/people';
import { clientName, getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import {
  type UnscoredRow,
  answerByChoices,
  decisionPackOf,
  shortlistRows,
  type DecisionState,
  type InterviewerSaid,
  type SendPage,
  type SentShortlist,
  type ShortlistRow,
} from '../domain/send.ts';

/**
 * The job's ranked candidates as Simple mode shows them (AIV-P1-263's rules), in rank order, how many people applied
 * and how many on the job are not assessed yet:
 * intake's applicants joined to assessment's ranking, both of which check the job for the member. Names from another
 * rubric version never show.
 */
export async function shortlistIn(
  ctx: WorkspaceContext,
  jobId: string,
): Promise<{
  rows: ShortlistRow[];
  applicants: number;
  notAssessed: number;
  interviewed: ReadonlySet<string>;
  unscored: UnscoredRow[];
}> {
  const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
  // At "Chosen for interview" or later (AIV-P1-477), scored or not: the Decision panel counts them.
  const interviewed = new Set(applicants.filter((a) => chosenOrDecided(a.stage)).map((a) => a.personId));
  const ranking = await getAssessment().listRanking(ctx, jobId);
  const people = new Set(applicants.map((a) => a.personId)).size;
  if (ranking.status !== 'ranked')
    return { rows: [], applicants: people, notAssessed: people, interviewed, unscored: [] };
  const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
  const names = new Map(
    rubric?.id === ranking.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
  );
  // A result citing nothing on an unreadable CV is not assessed (AIV-P1-776); read only when a result cites nothing.
  const empty = ranking.rows.filter((r) => r.notYetScored).map((r) => r.candidateId);
  const statuses = empty.length ? await getEvidence().listCvStatuses(ctx, jobId, empty) : [];
  // A removed application (AIV-P1-465) is off the job: it is neither offered nor sent.
  const rows = liveRows(toCandidateRows(applicants, assessedResults(ranking.rows, statuses), (id) => names.get(id)));
  // "3 not assessed yet" (AIV-P1-471): on the job, with no result; a headline never judges them.
  return {
    rows: shortlistRows(rows, await interviewersSaid(ctx, jobId)),
    applicants: people,
    notAssessed: rows.length - assessedRows(rows).length,
    interviewed,
    // Listed, never sent: a pack holds scored people only (AIV-P1-477).
    unscored: rows
      .filter((r) => r.score === null)
      .map((r) => ({ candidateId: r.personId, name: r.name, noEvidence: Boolean(r.noEvidence) })),
  };
}

/** What the interviewers recommended on the job's submitted scorecards, by person and round (AIV-P1-801). */
async function interviewersSaid(ctx: WorkspaceContext, jobId: string): Promise<Map<string, InterviewerSaid[]>> {
  const recommendations = await getInterviews().submittedRecommendations(ctx, jobId);
  const said = new Map<string, InterviewerSaid[]>();
  if (Object.keys(recommendations).length === 0) return said;
  const held = (await getInterviews().listInterviews(ctx, 'completed')).filter((i) => i.id in recommendations);
  // An interview keeps the record it was held on; the ranking lists who that record is now.
  const now = await survivorsOf(
    ctx,
    held.map((i) => i.candidateId),
  );
  for (const i of held) {
    const recommendation = recommendations[i.id];
    if (!recommendation) continue;
    const person = now.get(i.candidateId) ?? i.candidateId;
    const rounds = [...(said.get(person) ?? []), { round: i.round, roundName: i.roundName, recommendation }];
    said.set(
      person,
      rounds.toSorted((a, b) => a.round - b.round),
    );
  }
  return said;
}

/**
 * The latest send on the job with a live link (one undone or revoked has nothing left to track): its pack's links, what
 * the client did through them, and the interviews booked for its people.
 */
async function latestSend(ctx: WorkspaceContext, jobId: string, packIds: string[]): Promise<SentShortlist | null> {
  const decisions = getDecisions();
  const timeZone = await workspaceTimeZone(ctx);
  for (const packId of packIds) {
    const links = await decisions.listShares(ctx, packId);
    const [first] = links.toSorted((a, b) => a.sharedAt.getTime() - b.sharedAt.getTime());
    const live = links.filter((l) => l.state === 'active');
    if (!first || live.length === 0) continue;
    const pack = await decisions.getPack(ctx, packId);
    const members = new Set(pack?.members.map((m) => m.candidateId));
    const now = new Date();
    const booked = (await getInterviews().listInterviews(ctx, 'ongoing')).filter(
      (i) => i.jobId === jobId && members.has(i.candidateId) && i.scheduledAt !== null,
    );
    return {
      packId,
      client: first.clientName,
      sharedAt: first.sharedAt,
      today: calendarDate(first.sharedAt, timeZone) === calendarDate(now, timeZone),
      undoUntil:
        live.length > 0 && live.every((l) => undoable(l, now)) ? new Date(first.sharedAt.getTime() + UNDO_MS) : null,
      openedAt:
        links
          .flatMap((l) => l.lastOpenedAt ?? [])
          .toSorted((a, b) => a.getTime() - b.getTime())
          .at(0) ?? null,
      decided: Math.max(0, ...links.map((l) => l.responses.length)),
      of: members.size,
      interviews: new Set(booked.map((i) => i.candidateId)).size,
      links: live.map((l) => ({ shareId: l.id, client: l.clientName })),
    };
  }
  return null;
}

/**
 * "Send the shortlist" (AIV-P1-268): the job's ranked candidates with Simple mode's figures, the job's hiring owner as
 * the recipient offered, the answer-by days in the workspace's time zone, the latest send and the earlier shortlists.
 * Admins and recruiters on the job (`pack.prepare`); a hiring owner or interviewer gets the 403 page. 'notFound' for a
 * job the member cannot see or a malformed id; null with no workspace. Reads only: nothing is shared from here.
 */
export async function loadSendShortlist(jobId: string): Promise<SendPage | 'notFound' | null> {
  if (!z.uuid().safeParse(jobId).success) return 'notFound';
  try {
    const result = await inActiveWorkspace(async (ctx): Promise<SendPage | 'notFound'> => {
      const timeZone = await workspaceTimeZone(ctx);
      const header = await getJobs().getJobHeader(ctx, jobId);
      if (!header) return 'notFound';
      await getWorkspaces().authorize(ctx, 'pack.prepare', { jobId, clientId: header.job.clientId });
      const ownerId = header.job.hiringOwnerUserId;
      const owner = ownerId ? await getIdentity().getUser(ownerId) : null;
      const me = await getIdentity().getUser(ctx.userId, ctx);
      // Newest first; a decided pack is still an earlier shortlist, opened on its own page.
      const packs = await getDecisions().listPacks(ctx, jobId);
      const { rows, applicants, notAssessed, interviewed, unscored } = await shortlistIn(ctx, jobId);
      const guide = (await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId)) !== null;
      const target = decisionPackOf(packs);
      const pack = target ? await getDecisions().getPack(ctx, target.id) : null;
      const recorded = pack ? recording(pack.decisions) : undefined;
      const decidedAt = recorded?.decidedAt;
      const decidedBy = recorded?.decidedBy;
      const by = decidedBy ? await getIdentity().getUser(decidedBy, ctx) : null;
      const decision: DecisionState =
        target?.decided && pack && decidedAt
          ? { state: 'recorded', packId: pack.id, by: by?.displayName ?? null, at: decidedAt }
          : { state: 'none', packId: pack?.id ?? null, mayDecide: pack?.mayDecide ?? false };
      const packed = new Set(packs.flatMap((p) => p.candidateIds));
      return {
        jobId,
        job: header.job.title,
        client: await clientName(ctx, header.job.clientId),
        location: header.job.location,
        applicants,
        notAssessed,
        // Split by whether a pack holds them already, so the page never asks to add them again (AIV-P1-689).
        interviewed: [...interviewed].filter((id) => !packed.has(id)).length,
        inPack: [...interviewed].filter((id) => packed.has(id)).length,
        unscored,
        rows,
        guide,
        decision,
        recipient: owner ? { name: owner.displayName ?? owner.email, email: owner.email } : null,
        answerBy: answerByChoices(new Date(), timeZone),
        outbound: outboundOn(),
        // How long a link made now works, which the send's confirm states (AIV-P1-477).
        linkDays: (await getWorkspaces().getSettings(ctx)).clientShareLinkDays,
        workspace: (await getWorkspaces().getWorkspace(ctx))?.name ?? '',
        sender: me?.displayName ?? '',
        sent: await latestSend(
          ctx,
          jobId,
          packs.map((p) => p.id),
        ),
        earlier: packs.map((p) => ({ id: p.id, name: p.name, members: p.candidateIds.length })),
      };
    });
    return result ? result.value : null;
  } catch (error) {
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof IntakeError || error instanceof PackError) return 'notFound';
    throw error;
  }
}
