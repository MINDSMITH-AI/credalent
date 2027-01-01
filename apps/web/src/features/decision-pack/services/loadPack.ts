import { recording } from '../domain/pack.ts';
import { personLabel } from '@credalent/identity';
import 'server-only';
import { verifiedScore, type HistoryStep } from '@credalent/assessment';
import { PackError, type PackView } from '@credalent/decisions';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { IntakeError } from '@credalent/intake';
import { isAdmin, ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { forbidden } from 'next/navigation';
import { z } from 'zod';
import { needRows, type NeedRow } from '@/features/evidence-profile/domain/needs.ts';
import { assessedResults } from '@/features/evidence-profile/domain/cvStatus.ts';
import { liveRows, onJobRanking } from '@/features/ranking/domain/ranking.ts';
import { verifiedPercent } from '@/features/ranking/domain/simple.ts';
import { questionsView } from '@/features/evidence-profile/domain/questions.ts';
import { getAssessment, readSnapshotAsSystem } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getEvidence, readInspectedItemIds, readItemIdsButNotes } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { survivorsOf } from '@/server/people';
import { DECISION_TEMPLATES, notDelivered } from '@/features/message-candidates/domain/message.ts';
import { emailsByCause, type CandidateEmail } from '@/server/notifications';
import { clientName, getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import {
  byBackedScore,
  membersBySource,
  mayHire,
  packNextRound,
  scoreNow,
  byNeed,
  citedItemIds,
  withClaims,
  type CardSummary,
  packQuestions,
  type PackPage,
  type PackPreview,
  type PackQuestions,
  type SourcedRow,
} from '../domain/pack.ts';
import {
  countsInterview,
  interviewFindings,
  shownInInterview,
  withInterviews,
  type Round,
} from '../domain/interviewFindings.ts';

const isId = (id: string) => z.uuid().safeParse(id).success;

/**
 * One decision pack of the job (AIV-P2-010): its name, the job's title, when it was prepared and on which rubric
 * version, what the role needs and its weights, and its members in pack order with the scores snapshotted when they
 * joined and their card text (AIV-P2-011). The decisions module authorises it (`pack.view`: admins, recruiters and
 * hiring owners on the job); an interviewer gets the 403 page. 'notFound' for a pack of another job or workspace, or a
 * malformed id; null with no workspace. No model is called: the card text was written when the member joined.
 */
export const loadPack = (jobId: string, packId: string): Promise<PackPage | 'notFound' | null> =>
  // The overview's branding chip links to Settings for an admin only, who alone saves branding (AIV-P1-551).
  withPack(jobId, packId, async (ctx, page) => ({ ...page, mayBrand: isAdmin(ctx.role) }));

/**
 * The pack as the hiring owner will see it (AIV-P1-116), with `loadPack`'s access, answers and card text. Never a
 * contact detail, CV or evidence file (AGENTS.md 1.9): none is read here. Sends nothing and creates no file. AIV-P1-175
 * adds who it is prepared for, the job's counts as of now, and each member's levels from the assessment they joined
 * with, through the assessment and evidence contracts, which check the job for the member again. AIV-P1-176 adds each
 * member's stored suggested questions, read only: no model is called.
 */
export const loadPackPreview = (jobId: string, packId: string): Promise<PackPreview | 'notFound' | null> =>
  withPack(jobId, packId, readPreview);

/**
 * `loadPackPreview` inside a context already open, for "Share with client" (AIV-P2-013), which shares what this returns.
 * Throws what `getPack` throws (`ForbiddenError`, `PackError`).
 */
export const previewIn = (ctx: WorkspaceContext, jobId: string, packId: string): Promise<PackPreview | 'notFound'> =>
  isId(jobId) && isId(packId) ? openPack(ctx, jobId, packId, readPreview) : Promise.resolve('notFound');

/**
 * The pack for its results report (AIV-P1-306), inside a context already open. A member whose summary is still being
 * written reads as one with none, with the competencies of the assessment they joined with: an email cannot say
 * "Preparing summary". Throws what `getPack` throws.
 */
export const resultsIn = (ctx: WorkspaceContext, jobId: string, packId: string): Promise<PackPage | 'notFound'> =>
  openPack(ctx, jobId, packId, async (_ctx, page, opened) => ({
    ...page,
    members: await withoutPreparing(ctx, page.members, opened),
  }));

/**
 * The members as what leaves the workspace shows them: a summary still being written is the competencies of the
 * assessment they joined with. An email and a client link keep what they were sent with, so "being prepared" would stay
 * there for good (AIV-P1-801).
 */
async function withoutPreparing(
  ctx: WorkspaceContext,
  members: PackPage['members'],
  { pack, rubric, roundOf, t }: Opened,
): Promise<PackPage['members']> {
  const names = new Map(rubric?.competencies.map((c) => [c.id, c.name] as const) ?? []);
  const joined = new Map(pack.members.map((m) => [m.candidateId, m.assessmentId] as const));
  const settled: PackPage['members'] = [];
  for (const m of members)
    settled.push(
      m.summary.status === 'preparing'
        ? { ...m, summary: await withoutSummary(ctx, joined.get(m.candidateId) ?? '', names, roundOf, t) }
        : m,
    );
  return settled;
}

const readPreview = async (ctx: WorkspaceContext, page: PackPage, opened: Opened): Promise<PackPreview> => {
  const { pack, header, rubric, applicants, quotable } = opened;
  const { jobId } = page;
  const workspace = await getWorkspaces().getWorkspace(ctx);
  // In-house only: an agency job is prepared for its client, never the client's hiring owner by name.
  const ownerId = !header?.job.clientId && header?.job.hiringOwnerUserId;
  const owner = ownerId ? await getIdentity().getUser(ownerId) : null;
  const assessment = getAssessment();
  const statuses = await getEvidence().listCvStatuses(ctx, jobId, [...new Set(applicants.map((a) => a.personId))]);
  // AIV-P1-776: the ranking's rows, so an empty result on an unreadable CV is not counted.
  const ranking = await assessment.listRanking(ctx, jobId);
  const assessed =
    ranking.status === 'ranked' ? onJobRanking(assessedResults(ranking.rows, statuses), applicants).length : 0;
  const names = new Map(rubric?.competencies.map((c) => [c.id, c.name] as const) ?? []);
  const levels = new Map<string, NeedRow[] | null>();
  const questions = new Map<string, PackQuestions>();
  const verified = new Map<string, number | null>();
  for (const m of pack.members) {
    const latest = rubric ? await visible(() => assessment.getLatestAssessment(ctx, m.candidateId, jobId)) : null;
    // SAFETY: only the assessment the member joined with; once a newer one replaced it, "Not yet available".
    levels.set(m.candidateId, latest && latest.id === m.assessmentId ? needRows(latest.competencies, names) : null);
    // The share of the score the pack shows, by the ranking's own rule, so both read the same figure (AIV-P1-785).
    const snapshot = await readSnapshotAsSystem(ctx, m.assessmentId);
    verified.set(
      m.candidateId,
      snapshot && verifiedPercent({ backedScore: m.backedScore, verifiedScore: verifiedScore(snapshot) }),
    );
    const stored = rubric ? await visible(() => assessment.getSuggestedQuestions(ctx, m.candidateId, jobId)) : null;
    // The evidence names the sources; stale questions are not shown, so it is read only for a current set.
    const fresh = stored?.status === 'suggested' && !stored.stale;
    const evidence = fresh ? await getEvidence().listEvidenceForCandidate(ctx, m.candidateId, jobId) : [];
    questions.set(m.candidateId, packQuestions(stored && questionsView(stored, names, evidence)));
  }
  return {
    workspace: workspace?.name ?? '',
    name: page.name,
    job: page.job,
    preparedFor: page.client ?? (owner ? personLabel(owner) : null),
    preparedAt: page.preparedAt,
    note: page.note,
    // AIV-P1-218: the decisions travel with the pack, with who recorded them and when; never the reason (audit text).
    // The recorder by display name only: an address would make the view unshareable (`raw_data_in_view`).
    decided: page.decided && { by: await displayName(recording(pack.decisions)?.decidedBy), at: page.decided.at },
    // AIV-P1-287: "Advance to Round 2" in the recipient's view as on the recruiter's page.
    nextRound: page.nextRound,
    competencies:
      rubric?.competencies
        .toSorted((a, b) => b.weightPercent - a.weightPercent)
        .map((c) => ({
          competencyId: c.id,
          name: c.name,
          weightPercent: c.weightPercent,
          needed: c.levelNeeded,
          required: c.type === 'mandatory',
        })) ?? null,
    counts: {
      cvsRead: statuses.filter((s) => ['read', 'needs_name', 'parsed'].includes(s.cv?.status ?? '')).length,
      assessed,
      asOf: new Date(),
    },
    // SAFETY: named fields only, and the sources by label (`membersBySource`): an interviewer's name, words and
    // recommendation stay on the recruiter's page.
    members: membersBySource(await withoutPreparing(ctx, page.members, opened), quotable).map(
      ({
        candidateId,
        name,
        backedScore,
        upperBound,
        summary,
        facts,
        decision,
        findings,
        countsInterviews,
        scorecards,
        early,
      }) => ({
        candidateId,
        name,
        backedScore,
        upperBound,
        summary,
        facts,
        decision,
        findings,
        countsInterviews,
        interviewed: scorecards.length + early.length > 0,
        verified: verified.get(candidateId) ?? null,
        levels: levels.get(candidateId) ?? null,
        questions: questions.get(candidateId) ?? { status: 'not_suggested' },
      }),
    ),
  };
};

/** A member's display name, or null with none: never their address. */
const displayName = async (userId: string | undefined) =>
  (userId ? (await getIdentity().getUser(userId))?.displayName : null) ?? null;

/** A read of a member's assessment, or null when the reader may no longer see the member (a merged person). */
async function visible<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}

/**
 * A member's card text: the stored summary, or while none is stored "Preparing summary". An unavailable one carries the
 * competencies meeting the job's need and those short of it, from the assessment the member joined with.
 */
async function cardOf(
  ctx: WorkspaceContext,
  member: PackView['members'][number],
  stored: PackView['summaries'][number] | undefined,
  names: ReadonlyMap<string, string>,
  roundOf: RoundOf,
  t: Translator,
): Promise<CardSummary> {
  if (!stored) return { status: 'preparing' };
  if (!stored.summary) return withoutSummary(ctx, member.assessmentId, names, roundOf, t);
  const snapshot = roundOf.size && names.size ? await readSnapshotAsSystem(ctx, member.assessmentId) : null;
  return {
    status: 'ready',
    summary: withInterviews(
      stored.summary,
      await interviewLabels(ctx, snapshot?.competencies ?? [], names, roundOf, t),
      names.values(),
    ),
  };
}

/** "Round 2 interview" by the name of each competency whose level rests on interviews alone (AIV-P1-785). */
async function interviewLabels(
  ctx: WorkspaceContext,
  competencies: Parameters<typeof shownInInterview>[0],
  names: ReadonlyMap<string, string>,
  roundOf: RoundOf,
  t: Translator,
) {
  const cited = roundOf.size ? competencies.flatMap((c) => c.proven.itemIds) : [];
  const shown = shownInInterview(competencies, names, roundOf, await readItemIdsButNotes(ctx, cited));
  return new Map(
    [...shown].map(([name, r]) => [
      name,
      t('decisionPack.summary.interviewSource', { round: r.roundName ?? t('interviews.roundNumber', { n: r.round }) }),
    ]),
  );
}

/** An unavailable card: the competencies meeting the job's need and those short of it, from the named assessment. */
async function withoutSummary(
  ctx: WorkspaceContext,
  assessmentId: string,
  names: ReadonlyMap<string, string>,
  roundOf: RoundOf,
  t: Translator,
): Promise<CardSummary> {
  // The snapshot the member joined with, never a newer result. Not authorised itself: `getPack` authorised this job.
  const snapshot = names.size ? await readSnapshotAsSystem(ctx, assessmentId) : null;
  const labels = await interviewLabels(ctx, snapshot?.competencies ?? [], names, roundOf, t);
  const rows = snapshot
    ? byNeed<SourcedRow>(
        needRows(snapshot.competencies, names).map((row) => {
          const interview = labels.get(row.name);
          return interview ? { ...row, interview } : row;
        }),
      )
    : null;
  return { status: 'unavailable', strengths: rows?.strengths ?? [], risks: rows?.risks ?? [] };
}

/**
 * `scoreNow` for one member (AIV-P1-287), reading the score's history only when there is a change to explain.
 * shortcut: two assessment reads per member with a change, and the preview reads the latest result again; add a
 * per-pack read to the assessment contract when packs hold dozens of members.
 */
async function nowOf(
  ctx: WorkspaceContext,
  member: PackView['members'][number],
  jobId: string,
  rubricVersionId: string,
  roundOf: RoundOf,
  scoreHistory: () => Promise<HistoryStep[] | null>,
) {
  const latest = await visible(() => getAssessment().getLatestAssessment(ctx, member.candidateId, jobId));
  if (!scoreNow(member, latest, rubricVersionId, undefined, roundOf)) return null;
  const history = await scoreHistory();
  // The newest step that moved the score: a re-assessment that changed nothing is not its cause.
  return scoreNow(
    member,
    latest,
    rubricVersionId,
    // Only a step since they joined explains the difference; an older one is not its cause.
    history?.find((step) => step.from !== step.to && (!member.addedAt || step.at >= member.addedAt)),
    roundOf,
  );
}

/** What `withPack` read on the way, for a reader that needs more than the page: the stored pack, the job, its rubric. */
type Opened = {
  pack: PackView;
  header: Awaited<ReturnType<ReturnType<typeof getJobs>['getJobHeader']>>;
  /** The approved rubric version, only while it is the pack's. */
  rubric: Awaited<ReturnType<ReturnType<typeof getApprovedRubricReads>['approvedRubric']>>;
  applicants: Awaited<ReturnType<ReturnType<typeof getIntake>['listApplicationsForJob']>>;
  roundOf: RoundOf;
  t: Translator;
  /** The items the summaries cite whose words a client may read quoted (`readItemIdsButNotes`). */
  quotable: ReadonlySet<string>;
};
type Translator = Awaited<ReturnType<typeof getTranslations>>;
/** The pack members' interviews on the job with a submitted scorecard, by id. */
type RoundOf = ReadonlyMap<string, Round>;

/** Opens the job's pack for the member as `loadPack` describes, then `read`s from it in the same context. */
async function withPack<T>(
  jobId: string,
  packId: string,
  read: (ctx: WorkspaceContext, page: PackPage, opened: Opened) => Promise<T>,
): Promise<T | 'notFound' | null> {
  if (!isId(jobId) || !isId(packId)) return 'notFound';
  try {
    const result = await inActiveWorkspace((ctx) => openPack(ctx, jobId, packId, read));
    return result ? result.value : null;
  } catch (error) {
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof IntakeError || error instanceof PackError) return 'notFound';
    throw error;
  }
}

/**
 * The pack's decision emails as the page counts them: who has one, whose failed or bounced, and whose waits for its
 * scheduled time (AIV-P2-075).
 */
const emailsOf = (byPerson: Map<string, CandidateEmail>) => ({
  emailed: [...byPerson.keys()],
  notDelivered: [...byPerson].flatMap(([id, e]) => (notDelivered(e.status) ? [id] : [])),
  scheduled: [...byPerson].flatMap(([id, e]) => (e.status === 'queued' && e.sendAfter ? [id] : [])),
});

/** `withPack`'s reads in an open context. */
async function openPack<T>(
  ctx: WorkspaceContext,
  jobId: string,
  packId: string,
  read: (ctx: WorkspaceContext, page: PackPage, opened: Opened) => Promise<T>,
): Promise<T | 'notFound'> {
  const pack = await getDecisions().getPack(ctx, packId);
  // SAFETY: the job comes from the stored pack; a pack of another job under this job's address is not found.
  if (pack?.jobId !== jobId) return 'notFound';
  const header = await getJobs().getJobHeader(ctx, jobId);
  const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
  const names = new Map(applicants.map((a) => [a.personId, a.displayName] as const));
  const completed = (await getInterviews().listInterviews(ctx, 'completed')).filter((i) => i.jobId === jobId);
  const ongoing = (await getInterviews().listInterviews(ctx, 'ongoing')).filter((i) => i.jobId === jobId);
  // A member merged since keeps the id they joined with; they are named and counted as who they are now (AIV-P1-799).
  // An interview keeps the record it was held on, so it is matched the same way (AIV-P1-801).
  const now = await survivorsOf(ctx, [
    ...new Set([...pack.members, ...completed, ...ongoing].map((who) => who.candidateId)),
  ]);
  const nowOn = (id: string) => now.get(id) ?? id;
  /** The interviews of the pack's members, each under the id its member joined with. */
  const ofMembers = <I extends { candidateId: string }>(interviews: I[]): I[] =>
    interviews.flatMap((i) => {
      const member =
        pack.members.find((m) => m.candidateId === i.candidateId) ??
        pack.members.find((m) => nowOn(m.candidateId) === nowOn(i.candidateId));
      return member ? [{ ...i, candidateId: member.candidateId }] : [];
    });
  const hire = (await getDecisions().listHiresForJobs(ctx, [jobId])).get(jobId.toLowerCase());
  const packed = new Set([...pack.members.map((m) => nowOn(m.candidateId)), ...(hire ? [hire] : [])]);
  // The workspace members who added someone or recorded the decisions, shown as the job header shows its hiring owner.
  const recorded = recording(pack.decisions);
  const decidedBy = recorded?.decidedBy;
  // The pack members' held interviews on the job (AIV-P1-287): their submitted scorecards, and the round "Advance" moves
  // to. Every role that reads a pack may list them (`interview.view`). shortcut: lists the workspace's completed
  // interviews and reads each scorecard one by one; add a per-job read to the interviews contract when a workspace holds
  // thousands.
  const submitted = ofMembers(completed);
  // Scorecards in before their interview's time read scheduled (AIV-P1-487). Their ratings are already in the current
  // score; the pack says so, and that only the recommendation waits for the time.
  const early = ofMembers(ongoing.filter((i) => i.scorecardEarly));
  const roundOf = new Map([...submitted, ...early].map((i) => [i.id, { round: i.round, roundName: i.roundName }]));
  // AIV-P1-471: admins and recruiters on the job see every submitted scorecard's recommendation beside Credalent's
  // suggestion; anyone else only what `getScorecard` gives them (their own scorecard).
  const recommendations = pack.mayPrepare ? await getInterviews().submittedRecommendations(ctx, jobId) : null;
  const adders = new Map(
    await Promise.all(
      [
        ...new Set([
          ...pack.members.flatMap((m) => m.addedBy ?? []),
          ...(decidedBy ? [decidedBy] : []),
          ...pack.hires.map((h) => h.recordedBy),
          ...submitted.map((i) => i.interviewerUserId),
        ]),
      ].map(async (userId) => {
        const user = await getIdentity().getUser(userId);
        return [userId, user ? personLabel(user) : null] as const;
      }),
    ),
  );
  // Every member's snapshot is on the pack's rubric version; once another is approved its competencies have no names.
  // Not authorised itself: `getPack` authorised this job for the member.
  const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
  const onPack = rubric?.id === pack.rubricVersionId && header?.approved?.id === rubric.id ? rubric : null;
  const competencies = new Map(onPack?.competencies.map((c) => [c.id, c.name] as const) ?? []);
  // SAFETY: what is only a candidate's word is labelled a claim on every read, whatever the stored summary says.
  const citedIds = [...new Set(pack.summaries.flatMap((s) => (s.summary ? citedItemIds(s.summary) : [])))];
  const inspected = await readInspectedItemIds(ctx, citedIds);
  const quotable = await readItemIdsButNotes(ctx, citedIds);
  const summaries = new Map(
    pack.summaries.map(
      (s) => [s.candidateId, { ...s, summary: s.summary && withClaims(s.summary, inspected) }] as const,
    ),
  );
  const hired = new Set(pack.hires.map((h) => h.candidateId));
  // A hired person reads "Hire" everywhere (AIV-P1-785), never "Advance to Round 3".
  const decisions = new Map(
    pack.decisions.map((d) => [d.candidateId, hired.has(d.candidateId) ? 'hire' : d.decision] as const),
  );
  const facts = new Map(pack.facts.map(({ candidateId, ...known }) => [candidateId, known] as const));
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const partlyShown = roundOf.size ? await getInterviews().submittedPartlyShown(ctx, jobId) : {};
  const partly = (candidateId: string) =>
    Object.fromEntries(
      [...submitted, ...early].flatMap((i) =>
        i.candidateId === candidateId ? [[i.id, partlyShown[i.id] ?? []] as const] : [],
      ),
    );
  const members: PackPage['members'] = [];
  // In reading order: highest backed score first (AIV-P1-165).
  for (const m of byBackedScore(pack.members)) {
    const by = m.addedBy && adders.get(m.addedBy);
    // Read once, and only for someone interviewed or whose score moved.
    let steps: Promise<HistoryStep[] | null> | undefined;
    const history = () => (steps ??= visible(() => getAssessment().scoreHistory(ctx, m.candidateId, jobId)));
    const interviewed = [...submitted, ...early].some((i) => i.candidateId === m.candidateId);
    members.push({
      candidateId: m.candidateId,
      name: names.get(nowOn(m.candidateId)) ?? null,
      backedScore: m.backedScore,
      upperBound: m.upperBound,
      added: by && m.addedAt ? { by, at: m.addedAt } : null,
      summary: await cardOf(ctx, m, summaries.get(m.candidateId), competencies, roundOf, t),
      decision: decisions.get(m.candidateId) ?? null,
      mayHire:
        hired.size === 0 && mayHire(submitted.filter((i) => i.candidateId === m.candidateId).map((i) => i.round)),
      facts: facts.get(m.candidateId) ?? null,
      // One line a round, whatever the size of its panel.
      early: [
        ...new Map(
          early
            .filter((i) => i.candidateId === m.candidateId)
            .toSorted((a, b) => a.round - b.round)
            .map((i) => [i.round, { round: i.round, roundName: i.roundName }] as const),
        ).values(),
      ],
      // Their current score beside the snapshot, and what changed it (AIV-P1-287); the snapshot is never rewritten.
      // Only on the pack's rubric version, and not for a member the reader may no longer see.
      now: onPack ? await nowOf(ctx, m, jobId, pack.rubricVersionId, roundOf, history) : null,
      findings: interviewed
        ? interviewFindings((await history()) ?? [], competencies, roundOf, partly(m.candidateId))
        : [],
      // They joined with the latest result then, which counts every rating applied by then that moved it.
      countsInterviews: interviewed && countsInterview((await history()) ?? [], m.addedAt ?? pack.preparedAt),
      // Their submitted scorecards, by round (AIV-P1-287): the interview result next to the decision. SAFETY: the
      // recommendation comes from `submittedRecommendations` (`pack.prepare`: admins and recruiters on the job) or
      // `getScorecard`, which returns the scorecard only to its interviewer and admins; never to a hiring owner.
      scorecards: await Promise.all(
        submitted
          .filter((i) => i.candidateId === m.candidateId)
          .toSorted((a, b) => a.round - b.round)
          .map(async (i) => ({
            interviewId: i.id,
            round: i.round,
            roundName: i.roundName,
            by: adders.get(i.interviewerUserId) ?? null,
            recommendation: recommendations
              ? (recommendations[i.id] ?? null)
              : ((await getInterviews().getScorecard(ctx, i.id))?.draft?.recommendation ?? null),
          })),
      ),
    });
  }
  return read(
    ctx,
    {
      jobId,
      packId,
      name: pack.name,
      job: header?.job.title ?? '',
      client: await clientName(ctx, header?.job.clientId ?? null),
      preparedAt: pack.preparedAt,
      rubricVersion: header?.approved?.id === pack.rubricVersionId ? header.approved.version : null,
      role: onPack && {
        successStatement: header?.approved?.successStatement ?? '',
        competencies: onPack.competencies.map(({ name, weightPercent }) => ({ name, weightPercent })),
        mustHaves: onPack.competencies
          .filter((c) => c.type === 'mandatory')
          .map(({ name, levelNeeded }) => ({ name, levelNeeded })),
      },
      // A hiring owner reads the pack as the client does: sources by label (AGENTS.md 1.9).
      members: pack.mayPrepare ? members : membersBySource(members, quotable),
      note: pack.note,
      mayPrepare: pack.mayPrepare,
      // Who can still join a later pack: on the job, not in this one, not hired (AIV-P1-799).
      others: new Set(liveRows(applicants).flatMap((a) => (packed.has(a.personId) ? [] : [a.personId]))).size,
      mayDecide: pack.mayDecide,
      // AIV-P2-073: who already has their decision email, and whose was not delivered, read once; not authorised itself,
      // `getPack` authorised the pack.
      ...(pack.mayDecide &&
        pack.decisions.length > 0 &&
        emailsOf(await emailsByCause(ctx, pack.id, DECISION_TEMPLATES))),
      decided: recorded ? { by: (decidedBy && adders.get(decidedBy)) ?? null, at: recorded.decidedAt } : null,
      hires: pack.hires.map((h) => ({
        candidateId: h.candidateId,
        by: adders.get(h.recordedBy) ?? null,
        at: h.recordedAt,
      })),
      nextRound: packNextRound(await getInterviews().getRoundPlan(ctx, jobId), submitted, recorded?.decidedAt),
    },
    { pack, header, rubric: onPack, applicants, roundOf, t, quotable },
  );
}
