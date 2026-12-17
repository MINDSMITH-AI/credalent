import 'server-only';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { log } from '@credalent/observability';
import type { UndeliveredRequest } from '@credalent/evidence';
import type { Job } from '@credalent/jobs';
import type { WorkspaceContext } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import { toInterviewRows } from '@/features/interviews';
import { scorecardDue } from '@/features/interviews/domain/interviews.ts';
import { FIRST_PASS_MAX } from '@/features/inbox/domain/firstPass.ts';
import { needsPerson } from '@/features/mcp/domain/progress.ts';
import { latestRound } from '@/features/job-header/domain/jobHeader.ts';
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

/** Open jobs' display titles by id (`distinctTitles`): two jobs with one title read apart on every row. */
type Titles = ReadonlyMap<string, string>;
const retitled = <T extends { jobId: string; title: string }>(rows: T[], titles: Titles): T[] =>
  rows.map((r) => ({ ...r, title: titles.get(r.jobId) ?? r.title }));

// An applicant still unnamed (no CV read yet) is "An applicant", never the intake placeholder.
const shownName = (name: string | null | undefined) => (!name || name === UNNAMED_APPLICANT ? null : name);

/**
 * The member's answered evidence requests whose answers have been read (AIV-P1-042), each with the candidate's name, the
 * job's title and how many of the candidate's uploads the malware scan refused. The evidence, candidates, jobs and files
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
  const items: AnsweredItem[] = [];
  // One after another: the reads share the request's transaction.
  // shortcut: two reads per answered request; batch them if a recruiter's desk holds more than a few dozen.
  for (const a of answered) {
    const person = await getCandidates().getPerson(ctx, a.candidateId);
    const job = await getJobs().getJob(ctx, a.jobId);
    if (!person || !job) continue;
    items.push({
      requestId: a.requestId,
      jobId: a.jobId,
      candidate: shownName(person.displayName),
      job: titles.get(a.jobId) ?? job.title,
      href: profileHref(a.candidateId, a.jobId),
      refused: refused.get(a.requestId) ?? 0,
    });
  }
  return items;
}

/**
 * Evidence requests whose email was not delivered (AIV-P1-170), each named with its candidate and job. The evidence,
 * candidates and jobs modules each authorise their own read (admins and recruiters).
 */
async function undelivered(
  ctx: WorkspaceContext,
  rows: UndeliveredRequest[],
  titles: Titles,
): Promise<Unaged<YouItem>[]> {
  const jobs = new Map<string, string>();
  const names = new Map<string, string | null>();
  const addresses = new Map<string, string>();
  // One after another: the reads share the request's transaction.
  // shortcut: two reads per undelivered request; batch them if a desk holds more than a few dozen.
  for (const r of rows) {
    const job = await getJobs().getJob(ctx, r.jobId);
    if (job) jobs.set(r.jobId, titles.get(r.jobId) ?? job.title);
    names.set(r.requestId, shownName((await getCandidates().getPerson(ctx, r.candidateId))?.displayName));
    const [address] = await getCandidates().contactEmails(ctx, r.candidateId);
    if (address) addresses.set(r.requestId, address);
  }
  return undeliveredItems(rows, jobs, names, addresses);
}

/**
 * "Your jobs" and the action cards the open jobs hold (AIV-P1-266), read through each contract, which authorises it and
 * the member's job scope: every job's ranking from one assessment read, the workspace's packs from one decisions read
 * (admins, recruiters and hiring owners, `pack.view`), and per job its applications (`candidate.view`) and, for admins
 * and recruiters, its evidence requests still with candidates. Reads one after another: they share the request's
 * transaction.
 * shortcut: one applications read per open job, and for admins and recruiters one evidence-requests read; add
 * workspace-wide reads to intake and evidence when a desk holds more than a few dozen open jobs.
 */
async function jobItems(
  ctx: WorkspaceContext,
  open: Job[],
  sends: boolean,
  now: Date,
  notDelivered: readonly UndeliveredRequest[],
) {
  if (ctx.role === 'interviewer')
    return { jobs: null, interview: [], proof: [], shortlists: [], decide: [], triage: [] };
  const clients = sends
    ? new Map((await getWorkspaces().listClients(ctx)).map((c) => [c.id, c.name] as const))
    : new Map<string, string>();
  const rankings = await getAssessment().listRankings(
    ctx,
    open.map((j) => j.id),
  );
  const packs = await getDecisions().listWorkspacePacks(ctx);
  // AIV-P1-333: a round with every scorecard in waits on the recruiter's decision; read only for those who record it.
  const interviews = sends
    ? [
        ...(await getInterviews().listInterviews(ctx, 'ongoing')),
        ...(await getInterviews().listInterviews(ctx, 'completed')),
      ]
    : [];
  const jobs: JobCard[] = [];
  const interview: Unaged<YouItem>[] = [];
  const proof: Unaged<YouItem>[] = [];
  const shortlists: Unaged<YouItem>[] = [];
  const decide: Unaged<YouItem>[] = [];
  const arrivals: number[] = [];
  const inInbox: { personId: string; ranked: boolean | null; needsLook: boolean }[] = [];
  for (const job of open) {
    const client = (job.clientId && clients.get(job.clientId)) || null;
    const applications = await getIntake().listApplicationsForJob(ctx, job.id);
    const onJob = packs.filter((p) => p.jobId === job.id);
    // Members are read only for a job with both a shared and an unshared ready pack, the one case they can change.
    const jobPacks =
      onJob.some(isShared) && onJob.some((p) => p.status === 'ready' && !isShared(p))
        ? unsentPacks(
            onJob,
            new Map((await getDecisions().listPacks(ctx, job.id)).map((p) => [p.id, p.candidateIds] as const)),
          )
        : onJob;
    const { card, toInvite } = jobCard({ ...job, client }, applications, rankings[job.id], jobPacks, sends);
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
    if (toInvite.length)
      interview.push({
        kind: 'interview',
        key: `interview-${job.id}`,
        jobId: job.id,
        job: job.title,
        applicationIds: toInvite,
        since: now,
      });
    const round = latestRound(interviews.filter((i) => i.jobId === job.id));
    // shortcut: any decided pack counts as that round's decision (packs carry no round), so once Round 1 is decided no
    // "Record Round 2 decision" card shows; give packs their round when pilot jobs run a second scored round.
    if (round?.done && !jobPacks.some((p) => p.status === 'decided'))
      decide.push({
        kind: 'roundDone',
        key: `round-${job.id}`,
        jobId: job.id,
        job: job.title,
        round: round.n,
        since: now,
      });
    // The Inbox's applications: intake stage new or first pass done (it lists by stage, not by assessment).
    const ranking = rankings[job.id];
    const ranked = new Set(ranking?.status === 'ranked' ? ranking.rows.map((r) => r.candidateId) : []);
    // An archived person is out of the Inbox and its count (listNewApplications), so out of this one too.
    const inbox = applications.filter((a) => (a.stage === 'new' || a.stage === 'first_pass_done') && !a.archivedAt);
    // AIV-P1-267: whose CV a person must read, as the Inbox reads it, so the two counts agree.
    const looks = new Set(
      inbox.length
        ? (await getEvidence().listCvStatuses(ctx, job.id, [...new Set(inbox.map((a) => a.personId))]))
            .filter(needsPerson)
            .map((s) => s.candidateId)
        : [],
    );
    for (const a of inbox) {
      arrivals.push(Math.min(now.getTime(), a.receivedAt.getTime()));
      inInbox.push({
        personId: a.personId,
        ranked: ranking?.status === 'ranked' ? ranked.has(a.personId) : null,
        needsLook: looks.has(a.personId),
      });
    }
    // A request whose email was not delivered is the "Send again" card's, not waiting on the candidate.
    const bounced = new Set(notDelivered.filter((r) => r.jobId === job.id).map((r) => r.candidateId));
    const requests = await getEvidence().listOpenRequests(ctx, job.id);
    const waiting = proofItem(
      job,
      requests.filter((r) => !bounced.has(r.candidateId)),
    );
    if (waiting) proof.push(waiting);
  }
  const triage: Unaged<YouItem>[] = arrivals.length
    ? [
        {
          kind: 'triage',
          key: 'triage',
          job: '',
          // People, as the Inbox's "Everyone N" and the sidebar count them (AIV-P1-489): one row per person.
          count: new Set(inInbox.map((a) => a.personId)).size,
          // As many as the Inbox's "Run first pass on N" runs at once.
          pending: Math.min(notYetAssessedCount(inInbox), FIRST_PASS_MAX),
          since: new Date(Math.min(...arrivals)),
        },
      ]
    : [];
  return { jobs, interview, proof, shortlists, decide, triage };
}

/**
 * The member's own client links (AIV-P2-015): those the client answered ("Client decisions received"), and the active
 * ones still waiting on the client, which leave "Waiting on others" once the client responds. The decisions module lists
 * only links on jobs the member can see (admins and recruiters); the jobs module names each job.
 */
async function clientLinks(ctx: WorkspaceContext, titles: Titles) {
  const received: ClientLinkItem[] = [];
  const waiting: Unaged<OthersItem>[] = [];
  for (const link of await getDecisions().listMyClientLinks(ctx)) {
    if (!link.respondedAt && link.state !== 'active') continue;
    const job = await getJobs().getJob(ctx, link.jobId);
    if (!job) continue;
    const item = {
      shareId: link.id,
      jobId: link.jobId,
      job: titles.get(link.jobId) ?? job.title,
      client: link.clientName,
      href: packHref(link.jobId, link.packId),
    };
    if (link.respondedAt) received.push(item);
    else waiting.push({ kind: 'client', key: `client-${link.id}`, since: link.sharedAt, ...item });
  }
  return { received, waiting };
}

/** The member's own interviews whose scorecard is due or started: `scorecardDue`, the rule the sidebar and Interviews count by. */
async function scorecards(ctx: WorkspaceContext, now: Date, titles: Titles): Promise<Unaged<YouItem>[]> {
  const mine = (await getInterviews().listInterviews(ctx, 'ongoing')).filter((i) => i.interviewerUserId === ctx.userId);
  return (await toInterviewRows(ctx, mine, now))
    .filter((r) => scorecardDue(r, ctx.userId))
    .map((r) => ({
      kind: 'scorecard',
      key: `scorecard-${r.id}`,
      jobId: r.jobId,
      interviewId: r.id,
      job: titles.get(r.jobId) ?? r.job,
      candidate: r.candidate,
      round: r.round,
      scheduledAt: r.scheduledAt,
      today: r.today,
      since: r.scheduledAt ? new Date(r.scheduledAt) : now,
    }));
}

/**
 * The offers of interview times that were answered or need new times (AIV-P1-312), until the interview is held or booked
 * another way: the member's own, and those of someone who has left or no longer recruits, which would reach nobody.
 */
async function timeOffers(ctx: WorkspaceContext, now: Date, titles: Titles): Promise<Unaged<YouItem>[]> {
  const news = (await getInterviews().listTimeOffers(ctx)).filter((o) => o.state !== 'waiting');
  if (!news.length) return [];
  const others = (await getWorkspaces().listMembers(ctx)).filter(
    (m) => m.userId !== ctx.userId && m.status === 'active' && (m.role === 'admin' || m.role === 'recruiter'),
  );
  const offers = new Map(
    news.filter((o) => others.every((m) => m.userId !== o.offeredBy)).map((o) => [o.interviewId, o]),
  );
  const mine = (await getInterviews().listInterviews(ctx, 'ongoing')).filter((i) => offers.has(i.id));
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
  const owners = new Map<string, Owner>();
  // shortcut: one identity read per untitled owner; a batch read in identity once workspaces grow.
  for (const id of wanted) {
    const title = titles.get(id);
    const user = title ? null : await getIdentity().getUser(id, ctx);
    owners.set(
      id,
      title ? { name: title, titled: true } : { name: user?.displayName || user?.email || '', titled: false },
    );
  }
  return owners;
}

/**
 * Interviews per completed hire for admins and recruiters (`insights.view`, which insights enforces too); null for the
 * other roles. A transaction of its own, so a failed read cannot abort the desk's (as the value dashboard's metrics) and
 * leaves the other cards. shortcut: reads the whole dashboard for its north star and pass line; add a narrow insights
 * read if the desk grows slow.
 */
async function hireCard(): Promise<HireCard | null> {
  try {
    const result = await inActiveWorkspace(async (ctx) =>
      ctx.role === 'admin' || ctx.role === 'recruiter' ? await getInsights().getDashboard(ctx) : null,
    );
    const dashboard = result?.value;
    if (!dashboard) return null;
    const { northStar, passLine } = dashboard;
    return { status: 'ready', before: northStar.baseline, now: northStar.actual, target: passLine };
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
    const sends = ctx.role === 'admin' || ctx.role === 'recruiter';
    const listed = (await getJobs().listJobs(ctx)).filter((j) => j.stage !== 'closed');
    // AIV-P1-489: two open jobs with one title read apart on every card (the Jobs list names them the same way).
    const titles = distinctTitles(listed, timeZone);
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
    const held = await jobItems(ctx, open, sends, now, notDelivered);
    const clients = await clientLinks(ctx, titles);
    const you = [
      ...byAge(held.interview, now, timeZone),
      ...byAge(held.proof, now, timeZone),
      ...byAge(held.shortlists, now, timeZone),
      ...byAge(held.decide, now, timeZone),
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
          ...(await scorecards(ctx, now, titles)),
          ...(sends ? await timeOffers(ctx, now, titles) : []),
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
      answered: sends ? await answeredItems(ctx, titles) : [],
      clientsReceived: clients.received,
      jobs: held.jobs,
      canAddJob: sends,
    };
  });
  if (!result) return null;
  return {
    ...result.value,
    hires: await hireCard(),
    demo: result.value.jobs?.length === 0 ? await demo() : null,
  };
}
