import 'server-only';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { log } from '@credalent/observability';
import type { UndeliveredRequest } from '@credalent/evidence';
import type { InterviewView, TimeOfferView } from '@credalent/interviews';
import type { Job } from '@credalent/jobs';
import type { WorkspaceContext } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import { toInterviewRows } from '@/features/interviews';
import { scorecardDue } from '@/features/interviews/domain/interviews.ts';
import { assessedResults } from '@/features/evidence-profile/domain/cvStatus.ts';
import { needsPerson } from '@/features/mcp/domain/progress.ts';
import { latestRound } from '@/features/job-header/domain/jobHeader.ts';
import { assessedRankings } from '@/server/assessed';
import { getAssessment } from '@/server/assessment';
import { getIdentity, getSessionUserId } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getInsights } from '@/server/insights';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getCandidates } from '@/server/people';
import { currentMembership, getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import {
  approvalItems,
  byAge,
  dayPart,
  demoWorkspace,
  isShared,
  unsentPacks,
  jobCard,
  notYetAssessedCount,
  proofItem,
  toApproveItems,
  toScheduleItem,
  isWaiting,
  undecidedItem,
  undeliveredItems,
  type AnsweredItem,
  type ClientLinkItem,
  distinctTitles,
  type DemoWorkspace,
  type Desk,
  type HireCard,
  type JobCard,
  type Owner,
  type OthersItem,
  type Unaged,
  type YouItem,
} from '../domain/desk.ts';
import { recruits } from '@credalent/workspaces';

/** Every job the member may see, by id: its title, and for an open one `distinctTitles`' (one title, read apart). */
type Titles = ReadonlyMap<string, string>;
const retitled = <T extends { jobId: string; title: string }>(rows: T[], titles: Titles): T[] =>
  rows.map((r) => ({ ...r, title: titles.get(r.jobId) ?? r.title }));

// An applicant still unnamed (no CV read yet) is "An applicant", never the intake placeholder.
const shownName = (name: string | null | undefined) => (!name || name === UNNAMED_APPLICANT ? null : name);

/**
 * The member's answered evidence requests whose answers have been read (AIV-P1-042), each with the candidate's name, the
 * job's title and how many of the candidate's uploads the malware scan refused. The evidence, candidates and files
 * modules each authorise their own read (admins and recruiters).
 */
async function answeredItems(ctx: WorkspaceContext, titles: Titles): Promise<AnsweredItem[]> {
  const answered = await getEvidence().listAnsweredRequests(ctx);
  if (!answered.length) return [];
  // No storage account: nothing could be uploaded, so nothing was refused.
  const refused =
    (await getFiles()?.files.refusedUploadCounts(
      ctx,
      answered.map((a) => a.requestId),
    )) ?? new Map<string, number>();
  const people = await getCandidates().getPeople(
    ctx,
    answered.map((a) => a.candidateId),
  );
  return answered.flatMap((a): AnsweredItem[] => {
    const person = people.get(a.candidateId);
    const job = titles.get(a.jobId);
    if (!person || job === undefined) return [];
    return [
      {
        requestId: a.requestId,
        jobId: a.jobId,
        candidate: shownName(person.displayName),
        job,
        href: profileHref(a.candidateId, a.jobId),
        refused: refused.get(a.requestId) ?? 0,
      },
    ];
  });
}

/**
 * Evidence requests whose email was not delivered (AIV-P1-170), each named with its candidate and job. The evidence and
 * candidates modules each authorise their own read (admins and recruiters).
 */
async function undelivered(
  ctx: WorkspaceContext,
  rows: UndeliveredRequest[],
  titles: Titles,
): Promise<Unaged<YouItem>[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.candidateId);
  const people = await getCandidates().getPeople(ctx, ids);
  const emails = await getCandidates().contactEmailsOf(ctx, ids);
  const names = new Map(rows.map((r) => [r.requestId, shownName(people.get(r.candidateId)?.displayName)]));
  const addresses = new Map<string, string>();
  for (const r of rows) {
    const [address] = emails.get(r.candidateId) ?? [];
    if (address) addresses.set(r.requestId, address);
  }
  return undeliveredItems(rows, titles, names, addresses);
}

/**
 * "Your jobs" and the action cards the open jobs hold (AIV-P1-266), read through each contract, which authorises it and
 * the member's job scope, each for every open job at once (AIV-P1-574): the rankings, the packs (admins, recruiters and
 * hiring owners, `pack.view`), the applications (`candidate.view`) and, for admins and recruiters, the CV statuses and the
 * evidence requests still with candidates. Reads one after another: they share the request's transaction.
 */
async function jobItems(
  ctx: WorkspaceContext,
  open: Job[],
  sends: boolean,
  now: Date,
  notDelivered: readonly UndeliveredRequest[],
  ongoing: InterviewView[],
  offers: readonly TimeOfferView[],
  answeredOnDesk: ReadonlySet<string>,
) {
  if (ctx.role === 'interviewer')
    return {
      jobs: null,
      interview: [],
      toSchedule: [],
      proof: [],
      shortlists: [],
      decide: [],
      undecided: [],
      triage: [],
    };
  const clients = sends
    ? new Map((await getWorkspaces().listClients(ctx)).map((c) => [c.id, c.name] as const))
    : new Map<string, string>();
  const ids = open.map((j) => j.id);
  const rankings = await getAssessment().listRankings(ctx, ids);
  const packs = Map.groupBy(await getDecisions().listWorkspacePacks(ctx), (p) => p.jobId);
  // Members are read only for a job with both a shared and an unshared ready pack, the one case they can change.
  const partlyShared = ids.filter((id) => {
    const onJob = packs.get(id) ?? [];
    return onJob.some(isShared) && onJob.some((p) => p.status === 'ready' && !isShared(p));
  });
  const members = partlyShared.length ? await getDecisions().listPacksForJobs(ctx, partlyShared) : null;
  const applied = await getIntake().listApplicationsForJobs(ctx, ids);
  // A hire is on a pack, so with none there is nobody to read.
  const withHire = ids.filter((id) => packs.get(id)?.some((p) => p.hired));
  const hires = withHire.length ? await getDecisions().listHiresForJobs(ctx, withHire) : new Map<string, string>();
  // The Inbox's applications: intake stage new or first pass done (it lists by stage, not by assessment).
  // An archived person is out of the Inbox and its count (listNewApplications), so out of this one too.
  const inboxOf = new Map(
    [...applied].map(([id, all]) => [
      id,
      all.filter(
        (a) => (a.stage === 'new' || a.stage === 'first_pass_done') && !a.archivedAt && hires.get(id) !== a.personId,
      ),
    ]),
  );
  // AIV-P1-267: whose CV a person must read, as the Inbox reads it, so the two counts agree.
  const cvStatuses = sends
    ? await getEvidence().listCvStatusesForJobs(
        ctx,
        // With the people whose result cites nothing, for the counts below (AIV-P1-776): still one read.
        new Map(
          [...inboxOf].map(([id, inbox]) => {
            const ranking = rankings[id];
            const empty = ranking?.status === 'ranked' ? ranking.rows.filter((r) => r.notYetScored) : [];
            return [id, [...new Set([...inbox.map((a) => a.personId), ...empty.map((r) => r.candidateId)])]];
          }),
        ),
      )
    : null;
  const openRequests = sends ? await getEvidence().listOpenRequestsForJobs(ctx, ids) : null;
  // AIV-P1-333: a round with every scorecard in waits on the recruiter's decision; read only for those who record it.
  const interviews = Map.groupBy(
    sends ? [...ongoing, ...(await getInterviews().listInterviews(ctx, 'completed'))] : [],
    (i) => i.jobId,
  );
  // A hiring owner reads no statuses above; their counts still leave out an unread CV's empty result (AIV-P1-776).
  // SAFETY: only people with an application: `listRankings` keeps a merged-away person's result, and evidence refuses
  // a hiring owner anyone with no job.
  const ownerRows = sends
    ? null
    : await assessedRankings(
        ctx,
        Object.fromEntries(
          Object.entries(rankings).map(([id, ranking]) => {
            if (ranking.status !== 'ranked') return [id, ranking];
            const people = new Set(applied.get(id)?.map((a) => a.personId));
            return [id, { ...ranking, rows: ranking.rows.filter((r) => people.has(r.candidateId)) }];
          }),
        ),
      );
  const jobs: JobCard[] = [];
  const interview: Unaged<YouItem>[] = [];
  const toSchedule: Unaged<YouItem>[] = [];
  const undecided: Unaged<YouItem>[] = [];
  const offered = new Set(offers.map((o) => o.interviewId));
  const proof: Unaged<YouItem>[] = [];
  const shortlists: Unaged<YouItem>[] = [];
  const decide: Unaged<YouItem>[] = [];
  const arrivals: number[] = [];
  const inInbox: { personId: string; ranked: boolean | null; needsLook: boolean }[] = [];
  for (const job of open) {
    const client = (job.clientId && clients.get(job.clientId)) || null;
    const onJob = packs.get(job.id) ?? [];
    const inPacks = members?.get(job.id);
    const jobPacks = inPacks ? unsentPacks(onJob, new Map(inPacks.map((p) => [p.id, p.candidateIds]))) : onJob;
    const ranking = rankings[job.id];
    const { card, toInvite, readySince } = jobCard(
      { ...job, client },
      applied.get(job.id) ?? [],
      ranking?.status === 'ranked'
        ? { ...ranking, rows: ownerRows?.get(job.id) ?? assessedResults(ranking.rows, cvStatuses?.get(job.id) ?? []) }
        : ranking,
      jobPacks,
      sends,
      hires.get(job.id),
    );
    jobs.push(card);
    if (!sends) continue;
    // Sharing a shortlist is for admins and recruiters (`pack.share`); a hiring owner gets no card they cannot act on.
    for (const p of jobPacks)
      if (p.status === 'ready' && !isShared(p))
        shortlists.push({
          kind: 'pack',
          key: `pack-${p.id}`,
          jobId: job.id,
          packId: p.id,
          job: job.title,
          client,
          since: p.preparedAt,
        });
    // Choosing for interview is for admins and recruiters (`interview.schedule`), as the ranking offers it.
    if (readySince)
      interview.push({
        kind: 'interview',
        key: `interview-${job.id}`,
        jobId: job.id,
        job: job.title,
        applicationIds: toInvite,
        since: readySince,
      });
    const onRounds = interviews.get(job.id) ?? [];
    const round = latestRound(onRounds);
    // shortcut: any decided pack counts as that round's decision (packs carry no round), so once Round 1 is decided no
    // "Record Round 2 decision" card shows; give packs their round when pilot jobs run a second scored round.
    if (round?.done && !jobPacks.some((p) => p.status === 'decided'))
      decide.push({
        kind: 'roundDone',
        key: `round-${job.id}`,
        jobId: job.id,
        job: job.title,
        round: round.n,
        // The round's last interview, as the scorecard card counts from the interview's time.
        // shortcut: one with no booked time counts from when it was planned, which can overstate the wait; carry the
        // scorecard's submission time on InterviewView if recruiters skip booking.
        since: new Date(
          Math.max(...onRounds.filter((i) => i.round === round.n).map((i) => (i.scheduledAt ?? i.createdAt).getTime())),
        ),
      });
    const ranked = new Set(ranking?.status === 'ranked' ? ranking.rows.map((r) => r.candidateId) : []);
    const looks = new Set((cvStatuses?.get(job.id) ?? []).filter(needsPerson).map((s) => s.candidateId));
    for (const a of inboxOf.get(job.id) ?? []) {
      arrivals.push(Math.min(now.getTime(), a.receivedAt.getTime()));
      inInbox.push({
        personId: a.personId,
        ranked: ranking?.status === 'ranked' ? ranked.has(a.personId) : null,
        needsLook: looks.has(a.personId),
      });
    }
    // A request whose email was not delivered is the "Send again" card's, not waiting on the candidate.
    const bounced = new Set(notDelivered.filter((r) => r.jobId === job.id).map((r) => r.candidateId));
    const waiting = proofItem(
      job,
      (openRequests?.get(job.id) ?? []).filter((r) => !bounced.has(r.candidateId)),
    );
    if (waiting) proof.push(waiting);
    const onOngoing = ongoing.filter((i) => i.jobId === job.id);
    // One she only looks at (ADR-029 point 11) has nothing of hers to do.
    const looksOnly = ctx.reach?.lookJobIds.includes(job.id) ?? false;
    const times = looksOnly ? null : toScheduleItem(job, onOngoing, offered);
    if (times) toSchedule.push(times);
    // Whoever another card already names: a request still out or her own answered one, an interview under way or to
    // invite, a round to decide. A draft and a colleague's answered request are on no card of hers, so not those.
    const roundCard = decide.some((d) => 'jobId' in d && d.jobId === job.id);
    const invited = new Set(toInvite);
    const named = new Set([
      ...(openRequests?.get(job.id) ?? []).flatMap((r) =>
        isWaiting(r.status) || answeredOnDesk.has(r.id) ? [r.candidateId] : [],
      ),
      ...onOngoing.map((i) => i.candidateId),
      ...(roundCard ? onRounds.map((i) => i.candidateId) : []),
      ...(applied.get(job.id) ?? []).flatMap((a) => (invited.has(a.applicationId) ? [a.personId] : [])),
    ]);
    const waits = looksOnly ? null : undecidedItem(job, applied.get(job.id) ?? [], named, hires.get(job.id));
    if (waits) undecided.push(waits);
  }
  const triage: Unaged<YouItem>[] = arrivals.length
    ? [
        {
          kind: 'triage',
          key: 'triage',
          job: '',
          // People, as the Inbox's "Everyone N" and the sidebar count them (AIV-P1-489): one row per person.
          count: new Set(inInbox.map((a) => a.personId)).size,
          pending: notYetAssessedCount(inInbox),
          since: new Date(Math.min(...arrivals)),
        },
      ]
    : [];
  return { jobs, interview, toSchedule, proof, shortlists, decide, undecided, triage };
}

/**
 * The member's own client links (AIV-P2-015): those the client answered ("Client decisions received"), and the active
 * ones still waiting on the client, which leave "Waiting on others" once the client responds. The decisions module lists
 * only links on jobs the member can see (admins and recruiters).
 */
async function clientLinks(ctx: WorkspaceContext, titles: Titles) {
  const received: ClientLinkItem[] = [];
  const waiting: Unaged<OthersItem>[] = [];
  for (const link of await getDecisions().listMyClientLinks(ctx)) {
    if (!link.respondedAt && link.state !== 'active') continue;
    const job = titles.get(link.jobId);
    if (job === undefined) continue;
    const item = {
      shareId: link.id,
      jobId: link.jobId,
      job,
      client: link.clientName,
      href: packHref(link.jobId, link.packId),
    };
    if (link.respondedAt) received.push(item);
    else waiting.push({ kind: 'client', key: `client-${link.id}`, since: link.sharedAt, ...item });
  }
  return { received, waiting };
}

/**
 * The member's own interviews whose scorecard is due or started (`scorecardDue`): the desk is what needs them. The
 * sidebar, Interviews and the job cards count every one the member may see, so their figure can be higher.
 */
async function scorecards(
  ctx: WorkspaceContext,
  now: Date,
  titles: Titles,
  ongoing: InterviewView[],
): Promise<Unaged<YouItem>[]> {
  // Before the rows are read: each one costs its job, names and rubric.
  const mine = ongoing.filter((i) => i.interviewerUserId === ctx.userId && scorecardDue(i, ctx.userId));
  const created = new Map(mine.map((i) => [i.id, i.createdAt]));
  return (await toInterviewRows(ctx, mine, now)).map((r) => ({
    kind: 'scorecard',
    key: `scorecard-${r.id}`,
    jobId: r.jobId,
    interviewId: r.id,
    job: titles.get(r.jobId) ?? r.job,
    candidate: r.candidate,
    round: r.round,
    scheduledAt: r.scheduledAt,
    today: r.today,
    // One started with no booked time waits from when it was planned.
    since: r.scheduledAt ? new Date(r.scheduledAt) : (created.get(r.id) ?? now),
  }));
}

/**
 * The offers of interview times that were answered or need new times (AIV-P1-312), until the interview is held or booked
 * another way: the member's own, and those of someone who has left or no longer recruits, which would reach nobody.
 */
async function timeOffers(
  ctx: WorkspaceContext,
  now: Date,
  titles: Titles,
  ongoing: InterviewView[],
  all: readonly TimeOfferView[],
): Promise<Unaged<YouItem>[]> {
  const news = all.filter((o) => o.state !== 'waiting');
  if (!news.length) return [];
  const others = (await getWorkspaces().listMembers(ctx)).filter(
    (m) => m.userId !== ctx.userId && m.status === 'active' && recruits(m.role),
  );
  const offers = new Map(
    news.filter((o) => others.every((m) => m.userId !== o.offeredBy)).map((o) => [o.interviewId, o]),
  );
  const mine = ongoing.filter((i) => offers.has(i.id));
  return (await toInterviewRows(ctx, mine, now)).map((r) => {
    const offer = offers.get(r.id);
    return {
      kind: 'timeOffer',
      key: `time-offer-${r.id}`,
      jobId: r.jobId,
      interviewId: r.id,
      job: titles.get(r.jobId) ?? r.job,
      candidate: r.candidate,
      at: offer?.state === 'picked' ? offer.at.toISOString() : null,
      undelivered: offer?.state === 'undelivered',
      since: offer?.offeredAt ?? now,
    };
  });
}

/**
 * Each hiring owner named as their title in the workspace ("the VP Engineering"), else their name. Every read in the
 * context's transaction: a second pooled connection while it is held can exhaust the pool (as loadMembers).
 */
async function ownerNames(ctx: WorkspaceContext, ids: string[]): Promise<Map<string, Owner>> {
  const wanted = new Set(ids);
  if (!wanted.size) return new Map();
  const titles = new Map((await getWorkspaces().listMembers(ctx)).map((m) => [m.userId, m.title] as const));
  const users = await getIdentity().getUsers(
    [...wanted].filter((id) => !titles.get(id)),
    ctx,
  );
  return new Map(
    [...wanted].map((id): [string, Owner] => {
      const title = titles.get(id);
      const user = users.get(id);
      return [
        id,
        title ? { name: title, titled: true } : { name: user?.displayName || user?.email || '', titled: false },
      ];
    }),
  );
}

/**
 * Interviews per completed hire for admins and recruiters (`insights.view`, which insights enforces too); null for the
 * other roles. For a recruiter in a group insights counts the jobs they see only, and says so (`groupJobsOnly`). A transaction of its own, so a failed read cannot abort the desk's (as the value dashboard's metrics) and
 * leaves the other cards.
 */
async function hireCard(): Promise<HireCard | null> {
  try {
    const result = await inActiveWorkspace(async (ctx) =>
      recruits(ctx.role) ? await getInsights().getHires(ctx) : null,
    );
    if (!result?.value) return null;
    const { northStar, passLine, groupJobsOnly } = result.value;
    return {
      status: 'ready',
      before: northStar.baseline,
      now: northStar.actual,
      target: passLine,
      ...(groupJobsOnly && { groupJobsOnly }),
    };
  } catch (error) {
    unstable_rethrow(error);
    log.error({ area: 'desk', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'hires card failed');
    return { status: 'error' };
  }
}

/**
 * The demo workspace for an empty desk (AIV-P1-295), from the session user's own memberships only (the named read
 * keyed on them, ADR-005 point 4): nothing else of it is read. After the desk's transaction, as `listMyWorkspaces` opens
 * each membership's scope.
 */
async function demo(): Promise<DemoWorkspace | null> {
  const [member, userId] = await Promise.all([currentMembership(), getSessionUserId()]);
  if (!member || !userId) return null;
  return demoWorkspace(member.synthetic, await getWorkspaces().listMyWorkspaces(userId));
}

/**
 * My desk in Simple mode (AIV-P1-266), read through each source module's contract, which checks the member's role and
 * job scope. Every member but an interviewer gets a card per open job they may see; admins and recruiters also the
 * candidates to invite, the evidence waiting on proof, the rubrics to approve, the applications to triage, the requests not delivered and the
 * answered ones and the shortlists to send; a hiring owner the rubrics sent to them; every member their own scorecards
 * and the rubric approvals waiting on others (AIV-P1-014); with "Your jobs" empty, the demo workspace to see a filled
 * job in (AIV-P1-295). Null when there is no workspace.
 */
export async function loadDesk(): Promise<Desk | null> {
  const now = new Date();
  const result = await inActiveWorkspace(async (ctx): Promise<Omit<Desk, 'demo' | 'hires'>> => {
    const timeZone = await workspaceTimeZone(ctx);
    const sends = recruits(ctx.role);
    const all = await getJobs().listJobs(ctx);
    const listed = all.filter((j) => j.stage !== 'closed');
    // AIV-P1-489: two open jobs with one title read apart on every card (the Jobs list names them the same way).
    const titles = new Map([...all.map((j) => [j.id, j.title] as const), ...distinctTitles(listed, timeZone)]);
    const open = listed.map((j) => ({ ...j, title: titles.get(j.id) ?? j.title }));
    const approvals = retitled(await getJobs().listRubricApprovals(ctx), titles);
    // A version sent to this hiring owner waits on them, not on others.
    const isMine = (r: (typeof approvals)[number]) =>
      r.status === 'awaiting_approval' && ctx.role === 'hiring_owner' && r.hiringOwnerUserId === ctx.userId;
    const owners = await ownerNames(
      ctx,
      approvals.flatMap((r) => r.hiringOwnerUserId ?? []),
    );
    const notDelivered = sends ? await getEvidence().listUndeliveredRequests(ctx) : [];
    const ongoing = await getInterviews().listInterviews(ctx, 'ongoing');
    const offers = sends ? await getInterviews().listTimeOffers(ctx) : [];
    const answered = sends ? await answeredItems(ctx, titles) : [];
    const onDesk = new Set(answered.map((a) => a.requestId));
    const held = await jobItems(ctx, open, sends, now, notDelivered, ongoing, offers, onDesk);
    const clients = await clientLinks(ctx, titles);
    const you = [
      ...byAge(held.interview, now, timeZone),
      ...byAge(held.toSchedule, now, timeZone),
      ...byAge(held.proof, now, timeZone),
      ...byAge(held.shortlists, now, timeZone),
      ...byAge(held.decide, now, timeZone),
      ...byAge(held.undecided, now, timeZone),
      ...byAge(
        [
          ...(sends ? toApproveItems(retitled(await getJobs().listRubricsToApprove(ctx), titles)) : []),
          ...approvals.filter(isMine).map((r): Unaged<YouItem> => ({
            kind: 'ownerRubric',
            key: `owner-${r.versionId}`,
            jobId: r.jobId,
            job: r.title,
            version: r.version,
            since: r.sentAt,
          })),
          ...held.triage,
          ...(await undelivered(ctx, notDelivered, titles)),
          ...(await scorecards(ctx, now, titles, ongoing)),
          ...(sends ? await timeOffers(ctx, now, titles, ongoing, offers) : []),
        ],
        now,
        timeZone,
      ),
    ] as YouItem[];
    const others = [
      ...approvalItems(
        approvals.filter((r) => !isMine(r)),
        owners,
        now,
        timeZone,
      ),
      ...(byAge(clients.waiting, now, timeZone) as OthersItem[]),
    ];
    return {
      today: now,
      part: dayPart(now, timeZone),
      you,
      others,
      answered,
      clientsReceived: clients.received,
      jobs: held.jobs,
      noJob: all.length === 0,
      canAddJob: sends,
      canInvite: ctx.role === 'owner' || ctx.role === 'admin',
    };
  });
  if (!result) return null;
  return {
    ...result.value,
    hires: await hireCard(),
    demo: result.value.jobs?.length === 0 ? await demo() : null,
  };
}
