import type { JobRanking, RankingRow } from '@credalent/assessment';
import { ageInDays, oldestFirst, type MetricValue } from '@credalent/insights';
import { chosenOrDecided, type Stage } from '@credalent/intake';
import type { RubricApproval, RubricToApprove } from '@credalent/jobs';
import type { MyWorkspace } from '@credalent/workspaces';
import { offJob } from '@/features/ranking/domain/ranking.ts';
import type { ScoreFigures } from '@/features/ranking/domain/score.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import { SUGGESTIONS, suggestion, type Suggestion } from '@/features/ranking/domain/simple.ts';

// My desk in Simple mode (AIV-P1-266, board S.1; before it AIV-P2-016 to AIV-P2-018). The age and order rules are the
// insights module's, the match and suggestion Simple mode's (AIV-P1-263); this file shapes the facts the loader read
// into what the page shows. A suggestion orders attention: it rejects, contacts and hides no one (AGENTS.md 1.5).

/** Every queue item: the job it holds up ('' for none), since when, and its age in calendar days (0 is "Today"). */
type Queued = { key: string; job: string; since: Date; age: number };

/** The "Send again" preview of an undelivered evidence request (AIV-P1-170), as its controller hands it out. */
export type ResendView = {
  /** The row whose preview is open; null when none is. */
  opened: Extract<YouItem, { kind: 'undelivered' }> | null;
  /** The address the recruiter is sending to: starts as the one it went to, and may be corrected (AIV-P1-497). */
  address: string;
  onAddress: (address: string) => void;
  /** What the last attempt said went wrong, null before one. */
  error: 'failed' | 'invalidEmail' | 'emailTaken' | null;
  /** The last request sent again, for its success line; null before one. */
  done: { candidate: string | null } | null;
  /** Requests sent again from this page: their rows leave at once. */
  sent: readonly string[];
  onOpen: (item: Extract<YouItem, { kind: 'undelivered' }>) => void;
  onCancel: () => void;
  /** Sends it again; rejects when nothing was sent, so the preview says so. */
  onConfirm: () => Promise<void>;
};

/** Something that needs the member today: one action card each (AIV-P1-266, kept from AIV-P2-017). */
export type YouItem = Queued &
  /** Interview-bucket candidates not yet chosen: "Invite all N" opens the choose preview for these applications. */
  (
    | { kind: 'interview'; jobId: string; applicationIds: string[] }
    /** Chosen for interview, with no time booked and none offered (AIV-P1-786). */
    | { kind: 'toSchedule'; jobId: string; count: number }
    /** People past the Inbox with no decision, whom no other card names (AIV-P1-786). */
    | { kind: 'undecided'; jobId: string; count: number }
    /** Evidence requests still with candidates, since the first was sent. */
    | { kind: 'proof'; jobId: string; count: number }
    | { kind: 'rubric'; jobId: string; version: number; returned: boolean }
    | { kind: 'ownerRubric'; jobId: string; version: number }
    /** A ready shortlist pack not yet shared: "{client} is waiting", or the job's name with no client. */
    | { kind: 'pack'; jobId: string; packId: string; client: string | null }
    | {
        kind: 'scorecard';
        jobId: string;
        interviewId: string;
        /** Null for an applicant not yet named. */
        candidate: string | null;
        round: number;
        /** ISO time; null while not scheduled. */
        scheduledAt: string | null;
        today: boolean;
      }
    /**
     * The Inbox's new applications (`count`), and of those the people with no first pass on any of their jobs
     * (`pending`, those not assessed yet, AIV-P1-333).
     */
    | { kind: 'triage'; count: number; pending: number }
    /** The job's latest interview round has every scorecard in and no decision is recorded yet (AIV-P1-333). */
    | { kind: 'roundDone'; jobId: string; round: number }
    /**
     * An offer of interview times (AIV-P1-312): chosen (`at`, ISO), or null when its email was not delivered
     * (`undelivered`) or every time is gone or past.
     */
    | {
        kind: 'timeOffer';
        jobId: string;
        interviewId: string;
        candidate: string | null;
        at: string | null;
        undelivered: boolean;
      }
    /** An evidence request whose email was not delivered (AIV-P1-170): "Send again" after a preview. */
    | {
        kind: 'undelivered';
        jobId: string;
        requestId: string;
        /** Null for an applicant not yet named. */
        candidate: string | null;
        failure: 'failed' | 'bounced';
        /** The address it went to (admins and recruiters only see this card); empty when none is on record. */
        address: string;
        /** The message as the candidate was sent it, shown in the preview. */
        message: string;
      }
  );

/** What another person holds: "Moving on its own" (AIV-P1-266; AIV-P2-017, AIV-P1-014). */
export type OthersItem = Queued &
  (
    | {
        kind: 'approval';
        jobId: string;
        version: number;
        /** The hiring owner, by title in the workspace or else by name; null when the job has none. */
        owner: Owner | null;
        /** Approved by the hiring owner in the past week. */
        done: boolean;
      }
    /** A shortlist link the member shared, still waiting on the client (AIV-P2-015). */
    | { kind: 'client'; shareId: string; client: string; href: string }
  );

/** A hiring owner as the desk names them: their title in the workspace ("VP Engineering", `titled`), else their name. */
export type Owner = { name: string; titled: boolean };

/** One of the member's client links on My desk (AIV-P2-015): the job, the client and the pack it opens. */
export type ClientLinkItem = { shareId: string; jobId: string; job: string; client: string; href: string };

/** A queue item before its age is known. */
export type Unaged<T> = T extends unknown ? Omit<T, 'age'> : never;

/**
 * A candidate answered the member's evidence request and what they sent has been read (AIV-P1-042): "Sara Al Qahtani
 * answered your evidence request", with how many of their files the malware scan refused.
 */
export type AnsweredItem = {
  requestId: string;
  jobId: string;
  /** Null for an applicant not yet named. */
  candidate: string | null;
  job: string;
  href: string;
  refused: number;
};

/** What a job card's one next action is (AIV-P1-266), in the order `nextAction` checks. */
export type NextStep =
  | { kind: 'sendShortlist' | 'decideRound2'; packId: string }
  | { kind: 'reviewTop' | 'askProof'; count: number }
  | { kind: 'addCvs' | 'openCandidates' };

/** One card of "Your jobs" (AIV-P1-266). */
export type JobCard = {
  jobId: string;
  title: string;
  /** The agency's client; null for the team's own job, or for a role that may not list clients. */
  client: string | null;
  /** Applications to the job, from every source. */
  cvs: number;
  /** Of those, the people with a current assessment: the ranking's count, as the Jobs list shows it (AIV-P1-321). */
  assessed: number;
  /** The highest backed score among its applicants, with its claim range ("82 of 100", AIV-P1-328); null with nobody assessed. */
  best: ScoreFigures | null;
  counts: Record<Suggestion, number>;
  /** Its applications by where each stands (AIV-P1-786); someone removed from the job is counted nowhere. */
  stages: Record<PipelineStage, number>;
  /** Its assessed applicants' competency scores by what backs them (`coverageOf`). */
  coverage: Coverage;
  next: NextStep;
};

/** The pipeline's rows, in order. "Hired" is a recorded hire; the others are the application's stage. */
export const PIPELINE_STAGES = [
  'toAssess',
  'assessing',
  'interview',
  'round2',
  'hired',
  'notAdvanced',
  'saved',
  'withdrawn',
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

const STAGE_ROW: Record<Exclude<Stage, 'removed'>, PipelineStage> = {
  new: 'toAssess',
  first_pass_done: 'toAssess',
  assessing: 'assessing',
  interview: 'interview',
  in_process: 'interview',
  round2_shortlist: 'round2',
  not_advanced: 'notAdvanced',
  in_pool: 'saved',
  withdrawn: 'withdrawn',
};

/** Competency scores backed by evidence, resting on a claim only, or unknown: a claim counts zero (AGENTS.md 1.6). */
export type Coverage = { backed: number; claim: number; unknown: number };

/** Each competency of each row: backed when something was proven, else a claim when only claimed, else unknown. */
export function coverageOf(rows: readonly Pick<RankingRow, 'skills'>[]): Coverage {
  const total: Coverage = { backed: 0, claim: 0, unknown: 0 };
  for (const { skills } of rows)
    for (const s of skills) total[s.proven > 0 ? 'backed' : s.claimed > 0 ? 'claim' : 'unknown']++;
  return total;
}

/**
 * Interviews per completed hire for the desk's card, as insights hands the figures out: each carries its basis and notes,
 * so the card never shows a bare number (AGENTS.md 1.7). Before is the baseline, Now the observed figure, Target the pass line.
 */
export type HireCard =
  | {
      status: 'ready';
      before: MetricValue;
      now: MetricValue;
      target: MetricValue;
      /** Counted over the reader's groups' jobs only (a recruiter in a group): the card says so. */
      groupJobsOnly?: boolean;
    }
  | { status: 'error' };

/** The demo workspace an empty workspace's My desk points to (AIV-P1-295). */
export type DemoWorkspace = { workspaceId: string; name: string };

/**
 * The oldest of the member's own active workspaces flagged synthetic (the seeded demo, never a sign-up), when the open
 * one is not; null otherwise (a suspended or waiting demo would land on its banner, not a filled job). `mine` is the
 * session user's active memberships, oldest first (`listMyWorkspaces`): never a workspace they cannot reach.
 */
export function demoWorkspace(
  openSynthetic: boolean,
  mine: readonly Pick<MyWorkspace, 'id' | 'name' | 'synthetic' | 'status'>[],
): DemoWorkspace | null {
  const demo = openSynthetic ? undefined : mine.find((w) => w.synthetic && w.status === 'active');
  return demo ? { workspaceId: demo.id, name: demo.name } : null;
}

/** What My desk shows. */
export type Desk = {
  today: Date;
  part: DayPart;
  /** The action cards, in the board's order: to interview, waiting on proof, shortlists to send, then the rest. */
  you: YouItem[];
  others: OthersItem[];
  /** Empty for a role that sends no evidence requests. */
  answered: AnsweredItem[];
  /** The member's client links the client has answered (AIV-P2-015). */
  clientsReceived: ClientLinkItem[];
  /** Null for an interviewer, who sees the candidates they interview, not a job's whole field (`permissions.ts`). */
  jobs: JobCard[] | null;
  /** The workspace has no job at all, closed ones included: a recruiter's desk shows the first steps (AIV-P1-786). */
  noJob: boolean;
  /** The owner and admins invite colleagues (`member.invite`). */
  canInvite: boolean;
  /** Admins and recruiters add jobs and CVs (`job.create`); the server refuses the rest. */
  canAddJob: boolean;
  /** Admins and recruiters only (`insights.view`); null for the rest. */
  hires: HireCard | null;
  /** Only with "Your jobs" empty (AIV-P1-295). */
  demo: DemoWorkspace | null;
};

/** How many things need the member today: one per action card. */
export const needsYou = (desk: Pick<Desk, 'you' | 'answered' | 'clientsReceived'>) =>
  desk.you.length + desk.answered.length + desk.clientsReceived.length;

/**
 * The action cards `needsYou` counts that one job holds up, for the Jobs list's "Needs your action" (AIV-P1-283), by the
 * job's id (AIV-P1-527: two jobs with one title never share a card). The Inbox's triage card names no job.
 */
export const needsYouFor = (desk: Pick<Desk, 'you' | 'answered' | 'clientsReceived'>, job: { id: string }) =>
  [...desk.you, ...desk.answered, ...desk.clientsReceived].filter((card) => 'jobId' in card && card.jobId === job.id)
    .length;

/** Where a job's next step is done: its pack, its Add CVs page, or its ranking (My desk's row and the Jobs list's). */
export const nextStepHref = (jobId: string, next: NextStep) =>
  next.kind === 'sendShortlist' || next.kind === 'decideRound2'
    ? packHref(jobId, next.packId)
    : next.kind === 'addCvs'
      ? `/app/jobs/${jobId}/import`
      : `/app/jobs/${jobId}/candidates`;

/**
 * AIV-P1-489: open jobs that share a title are told apart by their team, or by their creation date when a team is missing
 * or repeated: "QA Automation Engineer · Payments platform". A job with a title of its own keeps it. Keyed by job id.
 */
export function distinctTitles(
  jobs: readonly { id: string; title: string; team: string | null; createdAt: Date }[],
  timeZone: string,
): Map<string, string> {
  const same = Map.groupBy(jobs, (job) => job.title.trim().toLowerCase());
  const date = (at: Date) =>
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(at);
  return new Map(
    jobs.map((job) => {
      const group = same.get(job.title.trim().toLowerCase()) ?? [];
      if (group.length < 2) return [job.id, job.title];
      const teams = group.map((each) => each.team?.trim().toLowerCase());
      const byTeam = job.team && teams.every((team) => team) && new Set(teams).size === group.length;
      return [job.id, `${job.title} · ${byTeam ? job.team : date(job.createdAt)}`];
    }),
  );
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** "Good morning" until 12:00, "Good afternoon" until 18:00, then "Good evening", by the hour in `timeZone`. */
export function dayPart(now: Date, timeZone: string): DayPart {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now));
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}

/** What `nextAction` reads of a job. */
export type JobFacts = {
  /** A ready shortlist pack never shared; null with none. */
  shortlistToSend: string | null;
  /** A ready pack shared and waiting on the Round 2 decision; null with none. */
  round2: string | null;
  /** Interview-bucket candidates not yet chosen. */
  toInterview: number;
  verifyFirst: number;
  /** Admins and recruiters send, invite, request and add CVs; a hiring owner only decides Round 2 and looks. */
  acts: boolean;
};

/** A job's one next action (AIV-P1-266; the order is owner-confirmable). */
export function nextAction(job: JobFacts): NextStep {
  if (!job.acts) return job.round2 ? { kind: 'decideRound2', packId: job.round2 } : { kind: 'openCandidates' };
  if (job.shortlistToSend) return { kind: 'sendShortlist', packId: job.shortlistToSend };
  if (job.round2) return { kind: 'decideRound2', packId: job.round2 };
  // "Review top 3" at most, as the board reads; fewer when fewer wait.
  if (job.toInterview > 0) return { kind: 'reviewTop', count: Math.min(job.toInterview, 3) };
  if (job.verifyFirst > 0) return { kind: 'askProof', count: job.verifyFirst };
  return { kind: 'addCvs' };
}

/** A pack as `listWorkspacePacks` gives it: shared once any client link was made for it. */
export type PackFacts = { id: string; status: string; links: { active: number; expired: number; revoked: number } };
export const isShared = (p: PackFacts) => p.links.active + p.links.expired + p.links.revoked > 0;

/**
 * A job's packs without the ready, never-shared ones whose people already went out in a shared pack of the job
 * (AIV-P1-477): those were sent another way, so they are no shortlist "to send". `members` are each pack's people.
 */
export function unsentPacks<P extends PackFacts>(packs: readonly P[], members: ReadonlyMap<string, readonly string[]>) {
  const sent = new Set(packs.filter(isShared).flatMap((p) => members.get(p.id) ?? []));
  return packs.filter(
    (p) => p.status !== 'ready' || isShared(p) || !(members.get(p.id) ?? []).some((id) => sent.has(id)),
  );
}

/**
 * The highest backed score and its row's claim range; ties go to the ranking's order. A row with no evidence to score
 * has no score (AIV-P1-325), so it is never the highest: with only those, no one is scored yet.
 */
const bestOf = (rows: readonly RankingRow[]): ScoreFigures | null => {
  const top = rows
    .filter((r) => !r.notYetScored)
    .reduce<RankingRow | undefined>((a, r) => (a && a.backedScore >= r.backedScore ? a : r), undefined);
  return top ? { backed: top.backedScore, upTo: top.upperBound } : null;
};

/**
 * A job's card and its Interview-bucket applications not yet chosen, in rank order, with when the first of them was
 * assessed (null with none): from its ranking rows of current applicants only (a person merged away keeps a result but
 * no application), its applications and its packs.
 */
export function jobCard(
  job: { id: string; title: string; client: string | null },
  applications: readonly { applicationId: string; personId: string; stage: Stage }[],
  ranking: JobRanking | undefined,
  packs: readonly PackFacts[],
  acts: boolean,
  /** Who was hired for the job (decisions' `listHiresForJobs`, AIV-P1-799). */
  hired?: string,
): { card: JobCard; toInvite: string[]; readySince: Date | null } {
  // Someone removed from the job (AIV-P1-465) or withdrawn is off it: neither counted nor offered. The pipeline alone still
  // says how many withdrew.
  const standing = new Map(applications.filter((a) => a.stage !== 'removed').map((a) => [a.personId, a]));
  const byPerson = new Map([...standing].filter(([, a]) => !offJob(a.stage)));
  const rows = ranking?.status === 'ranked' ? ranking.rows.filter((r) => byPerson.has(r.candidateId)) : [];
  const counts = Object.fromEntries(
    SUGGESTIONS.map((s) => [s, rows.filter((r) => suggestion(r) === s).length]),
  ) as Record<Suggestion, number>;
  const invite = rows.flatMap((r) => {
    const application = byPerson.get(r.candidateId);
    return application &&
      r.candidateId !== hired &&
      suggestion(r) === 'interview' &&
      !chosenOrDecided(application.stage)
      ? [{ id: application.applicationId, assessedAt: r.assessedAt }]
      : [];
  });
  const toInvite = invite.map((i) => i.id);
  const stages = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<PipelineStage, number>;
  for (const a of standing.values())
    if (a.stage !== 'removed') stages[a.personId === hired ? 'hired' : STAGE_ROW[a.stage]]++;
  const ready = packs.filter((p) => p.status === 'ready');
  return {
    card: {
      jobId: job.id,
      title: job.title,
      client: job.client,
      cvs: byPerson.size,
      assessed: rows.length,
      best: bestOf(rows),
      counts,
      stages,
      coverage: coverageOf(rows),
      next: nextAction({
        shortlistToSend: ready.find((p) => !isShared(p))?.id ?? null,
        round2: ready.find(isShared)?.id ?? null,
        toInterview: toInvite.length,
        verifyFirst: counts.verifyFirst,
        acts,
      }),
    },
    toInvite,
    // shortcut: a new assessment restarts a person's wait; store when they first reached the bucket if that misleads.
    readySince: invite.length ? new Date(Math.min(...invite.map((i) => i.assessedAt.getTime()))) : null,
  };
}

/**
 * AIV-P1-333: how many people in the Inbox have no first pass, as the Inbox's "Assess fully" counts them: a
 * person shows under their strongest first pass, so one with a first pass on any of their jobs is not counted, nor one
 * whose CV needs a look on any of them (`needsLook`, a person's to read). Per Inbox application, `ranked` is whether its
 * job's ranking lists them, null while the job's scoring guide waits for approval (nothing runs then).
 */
export function notYetAssessedCount(
  applications: readonly { personId: string; ranked: boolean | null; needsLook: boolean }[],
): number {
  const left = new Set(applications.filter((a) => a.ranked === true || a.needsLook).map((a) => a.personId));
  return new Set(applications.filter((a) => a.ranked === false && !left.has(a.personId)).map((a) => a.personId)).size;
}

/** Oldest first (insights' `oldestFirst`), each with its age on `now` in `timeZone`. */
export const byAge = <T extends { since: Date; job: string }>(items: readonly T[], now: Date, timeZone: string) =>
  oldestFirst(items).map((item) => ({ ...item, age: ageInDays(item.since, now, timeZone) }));

/** The rubric approvals (AIV-P1-014): waiting ones oldest first, then those the hiring owner approved this week. */
export function approvalItems(
  rows: RubricApproval[],
  owners: ReadonlyMap<string, Owner>,
  now: Date,
  timeZone: string,
): OthersItem[] {
  const ownerOf = (id: string | null) => {
    const owner = id ? owners.get(id) : undefined;
    return owner?.name ? owner : null;
  };
  const items = rows.map((r) => ({
    kind: 'approval' as const,
    key: `approval-${r.versionId}`,
    jobId: r.jobId,
    job: r.title,
    version: r.version,
    owner: ownerOf(r.hiringOwnerUserId),
    done: r.status === 'approved',
    since: r.sentAt,
  }));
  return [
    ...byAge(
      items.filter((i) => !i.done),
      now,
      timeZone,
    ),
    ...byAge(
      items.filter((i) => i.done),
      now,
      timeZone,
    ),
  ];
}

/** Rubrics waiting for the recruiter's own approval (AIV-P1-084, ADR-014). */
export const toApproveItems = (rows: RubricToApprove[]): Unaged<YouItem>[] =>
  rows.map((r) => ({
    kind: 'rubric',
    key: `rubric-${r.jobId}-${r.version}`,
    jobId: r.jobId,
    job: r.title,
    version: r.version,
    returned: r.status === 'returned',
    since: r.since,
  }));

/** Each undelivered evidence request (AIV-P1-170) as its row, since its failure; one with no job title is left out. */
export const undeliveredItems = (
  rows: { requestId: string; jobId: string; failure: 'failed' | 'bounced'; failedAt: Date; message: string }[],
  jobs: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string | null>,
  addresses: ReadonlyMap<string, string>,
): Unaged<YouItem>[] =>
  rows.flatMap((r) => {
    const job = jobs.get(r.jobId);
    return job === undefined
      ? []
      : [
          {
            kind: 'undelivered' as const,
            key: `undelivered-${r.requestId}`,
            jobId: r.jobId,
            requestId: r.requestId,
            job,
            candidate: names.get(r.requestId) ?? null,
            failure: r.failure,
            address: addresses.get(r.requestId) ?? '',
            message: r.message,
            since: r.failedAt,
          },
        ];
  });

/**
 * The job's people chosen for interview with no time booked and none offered to them (`offered`, interview ids), as one
 * card since the first was planned; null with none. An offer has its own card, or waits on the candidate.
 */
export function toScheduleItem(
  job: { id: string; title: string },
  interviews: readonly { id: string; status: string; createdAt: Date }[],
  offered: ReadonlySet<string>,
): Unaged<YouItem> | null {
  const waiting = interviews.filter((i) => i.status === 'to_schedule' && !offered.has(i.id));
  return waiting.length
    ? {
        kind: 'toSchedule',
        key: `to-schedule-${job.id}`,
        jobId: job.id,
        job: job.title,
        count: waiting.length,
        since: new Date(Math.min(...waiting.map((i) => i.createdAt.getTime()))),
      }
    : null;
}

// Past the Inbox and before a decision: `new` and `first_pass_done` are the triage card's.
const UNDECIDED: readonly Stage[] = ['assessing', 'interview', 'in_process'];
/** The people on a job past the Inbox with no final decision: My desk's card and the Decision step's one rule (AIV-P1-799). */
export const undecidedOn = <T extends { personId: string; stage: Stage; archivedAt?: Date | null }>(
  applications: readonly T[],
  hired: string | undefined,
): T[] => applications.filter((a) => UNDECIDED.includes(a.stage) && !a.archivedAt && a.personId !== hired);

/**
 * The job's people with no decision whom no other card names (`named`, person ids), as one card since the first applied;
 * null with none. A "Hold" keeps its stage, so those stay listed until decided (AGENTS.md 1.5: nothing is dropped).
 */
export function undecidedItem(
  job: { id: string; title: string },
  applications: readonly { personId: string; stage: Stage; receivedAt: Date; archivedAt?: Date | null }[],
  named: ReadonlySet<string>,
  hired?: string,
): Unaged<YouItem> | null {
  const left = undecidedOn(applications, hired).filter((a) => !named.has(a.personId));
  return left.length
    ? {
        kind: 'undecided',
        key: `undecided-${job.id}`,
        jobId: job.id,
        job: job.title,
        count: new Set(left.map((a) => a.personId)).size,
        since: new Date(Math.min(...left.map((a) => a.receivedAt.getTime()))),
      }
    : null;
}

/** A request still with the candidate: sent, and neither answered nor closed. */
const WAITING_STATUSES: readonly string[] = ['sent', 'opened', 'quiet'];
export const isWaiting = (status: string) => WAITING_STATUSES.includes(status);

/** The job's evidence requests still with candidates as one card, since the first was sent; null with none. */
export function proofItem(
  job: { id: string; title: string },
  requests: readonly { status: string; sentAt: Date | null }[],
): Unaged<YouItem> | null {
  // Answered ones are the member's to read (AIV-P1-042); drafts are not sent yet.
  const sent = requests.flatMap((r) => (WAITING_STATUSES.includes(r.status) && r.sentAt ? [r.sentAt.getTime()] : []));
  return sent.length
    ? {
        kind: 'proof',
        key: `proof-${job.id}`,
        jobId: job.id,
        job: job.title,
        count: sent.length,
        since: new Date(Math.min(...sent)),
      }
    : null;
}
