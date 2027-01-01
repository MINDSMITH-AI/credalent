import 'server-only';
import { scorecardDueDays, type InterviewFilter, type InterviewView } from '@credalent/interviews';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { toConsentView } from '@/features/interview-consent';
import { getIdentity } from '@/server/auth';
import { getAssessment } from '@/server/assessment';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getDecisions } from '@/server/decisions';
import { getJobs } from '@/server/jobs';
import { getCopyableTexts, outboundOn, statusesByCause } from '@/server/notifications';
import { getTeams } from '@/server/teams';
import { getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import {
  inListOrder,
  mayMeetAgain,
  scorecardDue,
  sameDay,
  withNextRounds,
  withPanels,
  type InterviewRow,
  type InterviewsData,
} from '../domain/interviews.ts';
import type { InterviewerOption } from '../domain/schedule.ts';
import type { ReminderState } from '../domain/reminder.ts';
import type { OfferState } from '../domain/timeOffer.ts';
import { recruits } from '@credalent/workspaces';

/**
 * Interviews as list rows: each one's candidate, job, interviewer and competencies by name. Call it only with interviews
 * the interviews contract returned for `ctx` (`listInterviews`, `getInterview`). Intake and jobs check the member's job
 * scope again themselves.
 */
export async function toInterviewRows(
  ctx: WorkspaceContext,
  interviews: InterviewView[],
  now: Date,
): Promise<InterviewRow[]> {
  if (!interviews.length) return [];
  const timeZone = await workspaceTimeZone(ctx);
  // One after another: they share the request's one transaction.
  const jobIds = [...new Set(interviews.map((i) => i.jobId))];
  // shortcut: reads the workspace's jobs whole for a few titles; add the title to the jobs contract's `jobsFor` if a
  // workspace holds hundreds of jobs.
  const jobs = new Map((await getJobs().listJobs(ctx)).map((j) => [j.id, j.title]));
  const names = new Map(
    [...(await getIntake().listApplicationsForJobs(ctx, jobIds)).values()]
      .flat()
      .map((a) => [a.applicationId, a.displayName]),
  );
  const rubrics = await getJobs().listApprovedRubrics(ctx, jobIds);
  const competencies = new Map([...rubrics.values()].flatMap((r) => r.competencies.map((c) => [c.id, c.name])));
  // Named as My desk names a hiring owner: their title in the workspace, else their name.
  const titles = new Map(
    (await getWorkspaces().listMembers(ctx)).filter((m) => m.status === 'active').map((m) => [m.userId, m.title]),
  );
  const users = await getIdentity().getUsers(
    [...new Set(interviews.map((i) => i.interviewerUserId))].filter((id) => id !== ctx.userId && !titles.get(id)),
    ctx,
  );
  return interviews.map((i) => {
    const user = users.get(i.interviewerUserId);
    const onRubric = rubrics.get(i.jobId)?.id === i.rubricVersionId;
    return {
      id: i.id,
      candidate: names.get(i.applicationId) ?? null,
      job: jobs.get(i.jobId) ?? '',
      round: i.round,
      roundName: i.roundName,
      roundFormat: i.roundFormat,
      interviewer:
        i.interviewerUserId === ctx.userId
          ? null
          : titles.get(i.interviewerUserId) || user?.displayName || user?.email || '',
      interviewerUserId: i.interviewerUserId,
      scheduledAt: i.scheduledAt?.toISOString() ?? null,
      today: !!i.scheduledAt && sameDay(i.scheduledAt, now, timeZone),
      status: i.status,
      dueDays: i.status === 'scorecard_due' && i.scheduledAt ? scorecardDueDays(i.scheduledAt, now, timeZone) : null,
      // shortcut: names come from the job's approved rubric now; an interview planned on a version since replaced
      // lists none. Read competencies by version when the jobs contract offers it.
      competencies: onRubric ? i.competencyIds.flatMap((id) => competencies.get(id) ?? []) : [],
      meetingUrl: i.meetingUrl,
      meetingTool: i.meetingTool,
      applicationId: i.applicationId,
      jobId: i.jobId,
      candidateId: i.candidateId,
      moved: i.timesMoved > 0,
      withdrawn: false,
      plannedAt: i.createdAt.toISOString(),
      match: null,
      client: null,
      nextRound: null,
      guide: null,
      panel: null,
      ownerJoin: null,
      ...(i.scorecardEarly && { early: true as const }),
    };
  });
}

/**
 * The hiring owner's "I'll join the interview" (AIV-P1-282) for each interview with no time yet, by interview id: the
 * candidate's answer on the newest answered shortlist link of the job, when it says so. The job's hiring owner is
 * pre-added only when that link went to them (by email); for any other contact only the time is pre-filled.
 * shortcut: reads every pack and link of each such job; add a read by job and candidate to decisions past ~50 packs.
 */
async function ownerJoins(ctx: WorkspaceContext, interviews: InterviewView[]) {
  const joins = new Map<string, NonNullable<InterviewRow['ownerJoin']>>();
  for (const jobId of new Set(interviews.map((i) => i.jobId))) {
    const ownerId = (await getJobs().getJob(ctx, jobId))?.hiringOwnerUserId ?? null;
    const ownerEmail = ownerId ? (await getIdentity().getUser(ownerId, ctx))?.email.toLowerCase() : undefined;
    const links = [];
    for (const pack of await getDecisions().listPacks(ctx, jobId))
      links.push(...(await getDecisions().listShares(ctx, pack.id)).filter((l) => l.respondedAt));
    links.sort((x, y) => (y.respondedAt?.getTime() ?? 0) - (x.respondedAt?.getTime() ?? 0));
    // The newest answer per candidate decides, whatever it says: an older "will join" does not outlive it.
    const said = new Map<string, NonNullable<InterviewRow['ownerJoin']> | null>();
    for (const link of links)
      for (const r of link.responses)
        if (!said.has(r.candidateId))
          said.set(
            r.candidateId,
            r.willJoin
              ? {
                  client: link.clientName,
                  userId: ownerEmail && link.clientEmail.toLowerCase() === ownerEmail ? ownerId : null,
                  times: r.times,
                }
              : null,
          );
    for (const i of interviews.filter((each) => each.jobId === jobId)) {
      const join = said.get(i.candidateId);
      if (join) joins.set(i.id, join);
    }
  }
  return joins;
}

/**
 * The round names of each job's plan with a completed interview, for "Plan the next round" (AIV-P2-096); read through
 * `getRoundPlan`, which authorises the job again. Only for admins and recruiters, who may plan rounds.
 */
async function nextRoundPlans(ctx: WorkspaceContext, completed: InterviewView[]) {
  const plans = new Map<string, (string | null)[]>();
  for (const jobId of new Set(completed.map((i) => i.jobId))) {
    const plan = await getInterviews().getRoundPlan(ctx, jobId);
    if (plan)
      plans.set(
        jobId,
        plan.rounds.map((r) => r.name),
      );
  }
  return plans;
}

/** The applications on these jobs another round may still be offered to (`mayMeetAgain`, AIV-P1-799). */
async function openToRounds(ctx: WorkspaceContext, completed: InterviewView[]) {
  const jobIds = [...new Set(completed.map((i) => i.jobId))];
  const hires = await getDecisions().listHiresForJobs(ctx, jobIds);
  return new Set(
    [...(await getIntake().listApplicationsForJobs(ctx, jobIds))].flatMap(([jobId, applications]) =>
      applications.flatMap((a) => (mayMeetAgain(a.stage, hires.get(jobId) === a.personId) ? [a.applicationId] : [])),
    ),
  );
}

/**
 * What the calendar shows beside the list (AIV-P1-311), read once for all the page's jobs: each candidate's evidence
 * score on the job, and the client a hiring owner who interviews comes from. Both through their contracts, which check
 * the member's job scope again. Returns what adds them to a row.
 */
async function calendarFacts(
  ctx: WorkspaceContext,
  rows: InterviewRow[],
): Promise<(row: InterviewRow) => InterviewRow> {
  // SAFETY: an interviewer gets no score: they judge what they see in the interview, not the ranking (`evidence.matrix`
  // refuses them too).
  const rankings =
    ctx.role === 'interviewer' ? {} : await getAssessment().listRankings(ctx, [...new Set(rows.map((r) => r.jobId))]);
  const clientOf = new Map<string, { ownerId: string | null; client: string | null }>();
  if (recruits(ctx.role)) {
    const clients = new Map((await getWorkspaces().listClients(ctx)).map((c) => [c.id, c.name]));
    for (const { id, clientId, hiringOwnerUserId: ownerId } of await getJobs().listJobs(ctx))
      if (clientId) clientOf.set(id, { ownerId, client: clients.get(clientId) ?? null });
  }
  return (row) => {
    const ranking = rankings[row.jobId];
    const score =
      ranking?.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === row.candidateId) : undefined;
    const from = clientOf.get(row.jobId);
    return {
      ...row,
      // AIV-P1-325: a result citing nothing has no match to show.
      match: score && !score.notYetScored ? { backed: score.backedScore, upTo: score.upperBound } : null,
      client: from && from.ownerId === row.interviewerUserId ? from.client : null,
    };
  };
}

/** Each offer of times not yet answered (AIV-P1-312), for who schedules: waiting, not delivered, or closed. */
async function openOffers(ctx: WorkspaceContext): Promise<Record<string, OfferState>> {
  const offers: [string, OfferState][] = [];
  for (const offer of await getInterviews().listTimeOffers(ctx))
    if (offer.state !== 'picked')
      offers.push([
        offer.interviewId,
        offer.state === 'waiting'
          ? { state: 'waiting', until: offer.expiresAt.toISOString() }
          : { state: offer.state === 'expired' ? 'closed' : offer.state },
      ]);
  return Object.fromEntries(offers);
}

/** The member's own due scorecards a reminder was asked for (AIV-P1-312): still to be sent, or used; one per scorecard. */
async function remindedAlready(ctx: WorkspaceContext, open: InterviewView[]): Promise<Record<string, ReminderState>> {
  const due = open.filter((i) => i.status === 'scorecard_due' && i.interviewerUserId === ctx.userId).map((i) => i.id);
  const statuses = await statusesByCause(ctx, 'scorecard-reminder', due);
  return Object.fromEntries([...statuses].map(([id, status]) => [id, status === 'queued' ? 'set' : 'used']));
}

/**
 * Who a recruiter may put on each job's rounds (AIV-P1-486), by name: the job's members who may interview on it (the
 * workspaces contract's `listJobInterviewers`) and its guests who have not accepted yet, marked `pending`. One option per
 * person, with every job it applies to; `guests` names a pending guest by invitation id.
 */
async function interviewerOptions(ctx: WorkspaceContext, jobIds: string[]) {
  const options = new Map<string, InterviewerOption>();
  const guests = new Map<string, string>();
  // shortcut: one identity read per member and job; a batch read in identity when a workspace has more than a handful.
  for (const jobId of new Set(jobIds)) {
    const job = await getJobs().getJob(ctx, jobId);
    if (!job) continue;
    const found = await getWorkspaces().listJobInterviewers(ctx, { jobId, clientId: job.clientId });
    for (const { userId } of found.members) {
      const known = options.get(userId);
      if (known) known.jobIds.push(jobId);
      else {
        const user = await getIdentity().getUser(userId, ctx);
        if (user) options.set(userId, { value: userId, label: user.displayName ?? user.email, jobIds: [jobId] });
      }
    }
    for (const guest of found.guests) {
      const label = guest.name ?? guest.email;
      guests.set(guest.id, label);
      options.set(guest.id, { value: guest.id, label, jobIds: [jobId], pending: true });
    }
  }
  return { options: [...options.values()].toSorted((a, b) => a.label.localeCompare(b.label)), guests };
}

/**
 * The Interviews page (AIV-P2-002): the ongoing and completed interviews the member may see, through `listInterviews`,
 * which checks `interview.view`, the member's job scope and, for an interviewer, that the interview is theirs. Null
 * with no workspace. The summary counts are of what this member sees. With `jobId`, that job's interviews only: the
 * job's Interviews tab (AIV-P1-165 §12), whose layout has already checked the member may see the job.
 */
// shortcut: reads every interview the member may see, then keeps one job's; filter by job in the contract past ~500.
export async function loadInterviews(jobId?: string, now = new Date()): Promise<InterviewsData | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const list = async (filter: InterviewFilter) => {
      const interviews = await getInterviews().listInterviews(ctx, filter);
      // The id comes from the URL, in either case; the stored ones are lower case.
      return jobId ? interviews.filter((i) => i.jobId === jobId.toLowerCase()) : interviews;
    };
    const completed = await list('completed');
    const guides = await getInterviews().guideStatuses(ctx);
    const open = await list('ongoing');
    const waiting = open.filter((i) => i.status === 'to_schedule');
    // The candidate's answers (AIV-P1-200) for the panel beside the calendar: booked interviews only.
    const consents = await getInterviews().listConsents(
      ctx,
      open.filter((i) => i.scheduledAt).map((i) => i.id),
    );
    // Where Credalent sends no email (AIV-P1-307) the recruiter sends the link, so the row says one was made.
    const linked = new Set(
      outboundOn()
        ? []
        : await getInterviews().listOpenLinks(
            ctx,
            open.filter((i) => i.scheduledAt).map((i) => i.id),
          ),
    );
    const schedules = recruits(ctx.role);
    // Who may be put on the open interviews' rounds, and the guests already waiting on them.
    const choices = schedules
      ? await interviewerOptions(
          ctx,
          open.map((i) => i.jobId),
        )
      : null;
    const pendingGuests = schedules
      ? await getInterviews().listPendingInterviewers(
          ctx,
          open.filter((i) => i.status === 'scheduled').map((i) => i.id),
        )
      : {};
    const ongoing = (await toInterviewRows(ctx, open, now)).map((r) => ({
      ...r,
      guestsWaiting: (pendingGuests[r.id] ?? []).flatMap((invitationId) => {
        const name = choices?.guests.get(invitationId);
        return name ? [{ invitationId, name }] : [];
      }),
      guide: guides.get(r.id) ?? null,
      // Unscheduled rows and rows this member may not see answers for: consent stays undefined.
      ...(r.scheduledAt && r.id in consents && { consent: toConsentView(consents[r.id]) }),
      linkOpen: linked.has(r.id),
    }));
    const held = await toInterviewRows(ctx, completed, now);
    const joins = recruits(ctx.role) ? await ownerJoins(ctx, waiting) : new Map();
    const plans = recruits(ctx.role) ? await nextRoundPlans(ctx, completed) : new Map();
    const openTo = plans.size ? await openToRounds(ctx, completed) : new Set<string>();
    const cancelled = await toInterviewRows(ctx, await list('cancelled'), now);
    const all = [...ongoing, ...held];
    const facts = jobId ? (row: InterviewRow) => row : await calendarFacts(ctx, [...all, ...cancelled]);
    return {
      now: now.toISOString(),
      // "2 of 3 scorecards in" on a round with several interviewers (AIV-P1-281).
      ongoing: inListOrder(withPanels(ongoing, all)).map((r) => facts({ ...r, ownerJoin: joins.get(r.id) ?? null })),
      completed: withNextRounds(withPanels(held, all), all, plans, openTo).map(facts),
      cancelled: cancelled.map((r) =>
        facts({
          ...r,
          // An interviewer sees no one else's part of the round; theirs is cancelled only by `withdrawInterviewer`, which
          // never takes a round's last interviewer.
          withdrawn:
            ctx.role === 'interviewer' ||
            all.some((other) => other.applicationId === r.applicationId && other.round === r.round),
        }),
      ),
      viewerId: ctx.userId,
      people: new Set(completed.map((i) => i.candidateId)).size,
      jobs: new Set(completed.map((i) => i.jobId)).size,
      interviewers: choices?.options ?? null,
      timeOffers: await openOffers(ctx),
      reminded: await remindedAlready(ctx, open),
      canInvite: outboundOn(),
      canCopy: getCopyableTexts() !== null,
      createsTeams: schedules && getTeams().available && (await getTeams().getTeamsConnection(ctx)) !== null,
      workWeek: (await getWorkspaces().getSettings(ctx)).workWeek,
    };
  });
  return result && result.value;
}

/**
 * The sidebar's Interviews count: the member's interviews that are booked or under way. Null
 * with no workspace, or when the read fails: the shell then shows no count rather than break every page.
 */
export async function countOngoingInterviews(): Promise<{ total: number; due: number } | null> {
  try {
    const result = await inActiveWorkspace(async (ctx) => ({
      all: await getInterviews().listInterviews(ctx, 'ongoing'),
      userId: ctx.userId,
    }));
    return (
      result && {
        // Booked or under way: one still to schedule is not an interview going on (AIV-P1-784).
        total: result.value.all.filter((i) => i.status !== 'to_schedule').length,
        due: result.value.all.filter((i) => scorecardDue(i, result.value.userId)).length,
      }
    );
  } catch (error) {
    // Next's redirect (no session) and 403 signals pass through.
    unstable_rethrow(error);
    log.error({ area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'count failed');
    return null;
  }
}
