import 'server-only';
import { isSkillGap, skillGapState, type SkillRow } from '@credalent/assessment';
import { evidenceQuotaReached } from '@/server/features';
import { bandPositions, listedCount, onJobRanking, tiedRank } from '@/features/ranking/domain/ranking.ts';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { parseRepositoryUrl, type EvidenceItemView, type WorkLinkRead } from '@credalent/evidence';
import { personLabel } from '@credalent/identity';
import { log } from '@credalent/observability';
import { JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { arrivedTooLongAgo } from '@/server/arrivals';
import { assessedRankings } from '@/server/assessed';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { getCandidates } from '@/server/people';
import { currentInterviewsOf } from '@/features/application-state';
import { glanceStatus } from '@/features/ranking/domain/glance.ts';
import { clientName, inActiveWorkspace, workspaceSteps } from '@/server/workspace';
import { cvFacts } from '../domain/cvFacts.ts';
import { messageHref } from '@/features/message-candidates/domain/message.ts';
import { cvDownloads } from '../domain/cvDownloads.ts';
import { rereadState } from '../domain/reread.ts';
import { cvView, waitingAtQuota, inProgressCv, type CvView } from '../domain/cvStatus.ts';
import { duplicateNotes, type DuplicateNote } from '../domain/duplicates.ts';
import { codeReadingViews } from '../domain/codeReading.ts';
import { citation, evidenceCards, sourceNotes, type SourceNoteView } from '../domain/evidenceCards.ts';
import { filesReadOf } from '../domain/filesRead.ts';
import { isReferable, referenceHref } from '../domain/references.ts';
import { needRows } from '../domain/needs.ts';
import type { Fit, ProfileData, ProfileExplanation } from '../domain/profile.ts';
import { addedLinkState, unreadCvLinks, type AddedLink } from '../domain/workLinks.ts';

const notInProgress = (cv: CvView | null) => (cv && !inProgressCv(cv) ? cv : null);

const ids = z.object({ candidateId: z.uuid(), jobId: z.uuid() });

/** The evidence read that holds each kind of source's "Unusual content in this source" notes. */
const NOTE_READS = { cv: 'getCvParse', document: 'getDocumentRead', shipped_product: 'getLinkRead' } as const;

// shortcut: one read per CV, document and link source; add a notes-by-candidate read to evidence if a candidate ever
// carries dozens of them.
async function notesOf(ctx: WorkspaceContext, evidence: readonly EvidenceItemView[]): Promise<SourceNoteView[]> {
  const sources = new Map(evidence.map((item) => [item.source.id, item.source]));
  const notes: SourceNoteView[] = [];
  for (const source of sources.values()) {
    if (!(source.kind in NOTE_READS)) continue;
    const read = await getEvidence()[NOTE_READS[source.kind as keyof typeof NOTE_READS]](ctx, source.id);
    notes.push(...sourceNotes(source, read?.notes ?? [], notes.length));
  }
  return notes;
}

/**
 * "Also submitted by another applicant" (AIV-P1-133): the candidate's flags, each citing the other applicant's source by
 * kind, label, name and date; linked to their profile when `applied` (this job's applicants, by person id, with their
 * names) holds them. The caller reads it for admins and recruiters only, and evidence and candidates refuse anyone else.
 */
async function duplicatesOf(
  ctx: WorkspaceContext,
  candidateId: string,
  jobId: string,
  applied: ReadonlyMap<string, string | null>,
): Promise<Map<string, DuplicateNote[]>> {
  const flags = await getEvidence().listDuplicateFlags(ctx, candidateId);
  if (!flags.length) return new Map();
  const described = await getEvidence().describeSources(
    ctx,
    flags.map((f) => (f.candidateId === candidateId ? f.otherSourceId : f.sourceId)),
  );
  // An applicant of this job is named from its list; anyone else from the candidates module.
  const names = new Map(applied);
  const others = [...new Set(described.map((s) => s.candidateId))].filter((id) => !names.has(id));
  // One at a time: a person read lifts the group's scope for its own read and must not interleave with another.
  for (const id of others) names.set(id, (await getCandidates().getPerson(ctx, id))?.displayName ?? null);
  // SAFETY: a recruiter in a group is told of no applicant they do not reach, nor of that applicant's source
  // (ADR-029 point 11): the candidates module reads such a person as nobody, and the flag is left out.
  const shown = ctx.reach ? described.filter((s) => applied.has(s.candidateId) || names.get(s.candidateId)) : described;
  return duplicateNotes(candidateId, jobId, flags, shown, names, new Set(applied.keys()));
}

/** The same work: a GitHub repository by owner and name, whatever the spelling; any other link as stored. */
const sameWork = (a: string, b: string) => {
  const x = parseRepositoryUrl(a);
  const y = parseRepositoryUrl(b);
  return x && y ? x.owner === y.owner && x.name === y.name : a === b;
};

/**
 * The links members added to the application (AIV-P1-469), each with who added it ("you" for the viewer) and its
 * read's state, from the candidate's reads. Intake authorises the job again; a job-scoped member gets no link, only
 * that one was added.
 */
async function addedLinksOf(
  ctx: WorkspaceContext,
  applicationId: string,
  reads: readonly WorkLinkRead[],
  seesLinks: boolean,
): Promise<AddedLink[]> {
  const added = await getIntake().listAddedLinks(ctx, applicationId);
  if (!added.length) return [];
  // shortcut: one identity read per member who added a link, as loadNotes does; a batch read once lists grow.
  const names = new Map(
    await Promise.all(
      [...new Set(added.map((a) => a.addedBy))].map(async (id) => {
        const user = await getIdentity().getUser(id, ctx);
        return [id, user ? personLabel(user) : null] as const;
      }),
    ),
  );
  return added.map((link) => ({
    sourceId: link.sourceId,
    url: seesLinks ? link.url : null,
    by: names.get(link.addedBy) ?? null,
    mine: link.addedBy === ctx.userId,
    at: link.addedAt.toISOString(),
    state: addedLinkState(reads.find((read) => sameWork(read.url, link.url))),
  }));
}

/**
 * A candidate's evidence profile for one job (AIV-P1-043, AIV-P1-044, AIV-P1-045): who they are, where the application stands, the
 * fit, why they rank there, and what each competency's score rests on. 'forbidden' when a job-scoped member (hiring
 * owner, interviewer) is not granted the job; 'notFound' for a job or candidate the workspace does not have, a
 * candidate who did not apply to the job, or a malformed id: none says whether the record exists elsewhere. Null with
 * no workspace. Intake, assessment and evidence check `candidate.view` on the job themselves; a refusal there renders
 * the 403 page (`inActiveWorkspace`). A hiring owner or interviewer granted the job reads the cited excerpts and the
 * sources' names, never a link to an uploaded file nor the "Unusual content" quotes (AGENTS.md 1.9).
 */
export async function loadProfile(
  candidateId: string,
  jobId: string | undefined,
): Promise<ProfileData | 'notFound' | 'forbidden' | null> {
  const parsed = ids.safeParse({ candidateId, jobId });
  if (!parsed.success) return 'notFound';
  const job = parsed.data.jobId;
  let workspaceId = '';
  const result = await inActiveWorkspace(async (ctx): Promise<ProfileData | 'notFound' | 'forbidden'> => {
    workspaceId = ctx.workspaceId;
    const found = await getJobs().getJob(ctx, job);
    // Row-level security hides an ungranted job, so a job-scoped member learns nothing about a job they cannot see.
    if (!found) return JOB_SCOPED_ROLES.includes(ctx.role) ? 'forbidden' : 'notFound';
    // shortcut: reads the job's whole applicant list to find one; add a single-application read to intake past ~500.
    const applicants = await getIntake().listApplicationsForJob(ctx, job);
    const applicant = applicants.find((a) => a.personId === candidateId);
    // Not an applicant of this job (or another workspace's person): nothing about them is read.
    if (!applicant) return 'notFound';
    const ranking = await getAssessment().listRanking(ctx, job);
    const interview = (await currentInterviewsOf(ctx)).get(applicant.applicationId);
    // SAFETY: raw candidate files and the quotes of unusual content are for admins and recruiters (AGENTS.md 1.9); the
    // evidence and files modules refuse a job-scoped member too.
    const seesFiles = !JOB_SCOPED_ROLES.includes(ctx.role);
    // Where the CV is (AIV-P1-165 §7), and its file name while no name is read from it; on screen only (AGENTS.md 1.2).
    const [status] = await getEvidence().listCvStatuses(ctx, job, [candidateId]);
    const fileId = applicant.displayName === UNNAMED_APPLICANT && seesFiles ? status?.cv?.fileId : null;
    const fileName = (fileId && (await getFiles()?.files.fileNames(ctx, [fileId]))?.get(fileId)) || null;
    // SAFETY: the card and the way to the raw file are for those the file route serves (AGENTS.md 1.9, `file.download`).
    const storedCvs = seesFiles ? await getEvidence().listCandidateCvs(ctx, candidateId) : [];
    const fileIds = storedCvs.flatMap((c) => (c.fileId ? [c.fileId] : []));
    const cvFiles = fileIds.length ? ((await getFiles()?.files.downloadStates(ctx, fileIds)) ?? new Map()) : new Map();
    const arrivals = fileIds.length ? await getIntake().filesOfPerson(ctx, candidateId) : [];
    const titles = new Map(arrivals.length ? (await getJobs().listJobs(ctx)).map((j) => [j.id, j.title]) : []);
    const downloads = cvDownloads(
      storedCvs,
      cvFiles,
      // Oldest first, and the card says when it first came in: the first arrival's job is the one kept.
      new Map(arrivals.toReversed().map(({ fileId: id, jobId: from }) => [id, titles.get(from) ?? ''])),
      // A closed job's candidates are not read again (AIV-P1-725); the server refuses it too.
      (cv) =>
        found.stage === 'closed'
          ? null
          : rereadState({ candidateId, jobId: job, sourceId: cv.sourceId }, cv, applicant.held),
    );
    const uncitedLinkCount = (await getEvidence().getEvidenceMapping(ctx, candidateId, job))?.uncitedLinkCount ?? 0;
    const listedProfiles = await getEvidence().listListedProfiles(ctx, candidateId, job);
    const unavailableRepositories = await getEvidence().listUnavailableRepositoryReads(ctx, candidateId, job);
    const workLinks = await getEvidence().listWorkLinks(ctx, candidateId, job);
    const addedLinks = await addedLinksOf(ctx, applicant.applicationId, workLinks, seesFiles);
    const references = await getEvidence().listReferences(ctx, candidateId, job);
    const checks = await getEvidence().listAuthorshipChecks(ctx, job, [candidateId]);
    const githubChecks = checks
      .filter((c) => c.provenAt || c.loginCapped || c.proofDiffers)
      .map(({ codeSelection: _paths, ...c }) => c);
    // Not authorised itself: `getJob` and `listRanking` above authorised this job for the member (as loadRanking does).
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, job);
    const readRepositories = checks
      .filter((c) => !['fork', 'check_live', 'checking'].includes(c.check.outcome))
      .map((c) => c.repository);
    const filesRead = filesReadOf(checks, new Map(rubric?.competencies.map((c) => [c.id, c.name] as const)));
    const hired = (await getDecisions().listHiresForJobs(ctx, [job])).get(job.toLowerCase()) === candidateId;
    const base = {
      ...(references.length && { references }),
      ...(githubChecks.length && { githubChecks }),
      ...(readRepositories.length && { readRepositories }),
      ...(filesRead.length && { filesRead }),
      ...(downloads.length && { cvDownloads: downloads }),
      jobId: job,
      jobTitle: found.title,
      client: await clientName(ctx, found.clientId),
      name: applicant.displayName,
      stage: applicant.stage,
      ...(hired && { hired: true as const }),
      ...(interview && { interview }),
      archived: Boolean(applicant.archivedAt),
      ...(applicant.held && { held: true as const }),
      canArchive: seesFiles,
      fileName,
      // Decided here from the member's role, not in the browser (AGENTS.md 1.3); the candidates module checks it again.
      canRename: seesFiles,
      ...(found.stage === 'closed' && { closed: true as const }),
      canRequestEvidence: seesFiles && found.stage !== 'closed',
      // As `ai_feedback.record` allows: everyone on the job but interviewers; the assessment module checks it again.
      canRateAi: ctx.role !== 'interviewer',
      uncitedLinkCount,
      listedProfiles: listedProfiles.map((claim) => (seesFiles ? claim : { ...claim, login: null })),
      unavailableRepositories: unavailableRepositories.map(({ sourceId, url }) => ({
        sourceId,
        url: seesFiles ? url : null,
      })),
      applicationId: applicant.applicationId,
      // As `application.add_link` allows: admins and recruiters; intake checks it again (AIV-P1-469).
      canAddLink: seesFiles,
      addedLinks,
      cvLinks: unreadCvLinks(workLinks, seesFiles),
      cvLinksNotRead: status?.cv?.linksNotRead ?? 0,
    };
    const none = { resultId: null, explanation: null, competencies: [], needs: [], notes: [], cvFacts: null };
    const viewOf = (rubricApproved: boolean) =>
      status &&
      cvView(
        {
          ...status,
          cvReceived: applicant.cvReceived,
          arrivalStuck: arrivedTooLongAgo(applicant.receivedAt),
          unnamed: applicant.displayName === UNNAMED_APPLICANT,
          held: applicant.held,
        },
        { jobId: job, rubricApproved },
        // A closed job's candidates are not read or assessed again (AIV-P1-725); the server refuses it too.
        seesFiles && found.stage !== 'closed',
      );
    // Asked only when the page would say the CV is being assessed.
    const waits = viewOf(true)?.state === 'assessing' && (await evidenceQuotaReached(ctx));
    const cv = (rubricApproved: boolean) => {
      const read = viewOf(rubricApproved);
      if (!read) return null;
      const view = waits ? waitingAtQuota(read) : read;
      // "Ask for another CV" (AIV-P1-468): the message to this applicant, for those who may write to candidates.
      return view.state === 'unreadable' && seesFiles
        ? { ...view, anotherCv: messageHref(job, { selected: [applicant.applicationId] }) }
        : view;
    };
    if (ranking.status === 'awaiting_rubric')
      return { ...base, fit: { status: 'awaiting_rubric' }, ...none, cv: cv(false) };
    // Ranks, totals and the status line are the job's without anyone removed (AIV-P1-465); a removed candidate's own
    // profile shows their scores and no position.
    const onJob = onJobRanking(ranking.rows, applicants);
    const removed = applicant.stage === 'removed';
    // For the counts only: ranks and rows are the ranking's own (AIV-P1-776).
    const assessedOnJob = (await assessedRankings(ctx, { [job]: { ...ranking, rows: onJob } })).get(job) ?? [];
    const row = (removed ? ranking.rows : onJob).find((r) => r.candidateId === candidateId);
    if (!row) return { ...base, fit: { status: 'not_scored' }, ...none, cv: cv(true) };
    const latest = await getAssessment().getLatestAssessment(ctx, candidateId, job);
    // The ranking row is the latest result on the approved version; a result on another version names no claims and
    // cites no evidence here.
    const results = latest?.rubricVersionId === ranking.rubricVersionId ? latest.competencies : [];
    const names = new Map(
      rubric?.id === ranking.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
    );
    const evidence = await getEvidence().listEvidenceForCandidate(ctx, candidateId, job);
    // SAFETY: a flag names another applicant, who may be on a job a hiring owner or interviewer is not granted
    // (AGENTS.md 1.3, 1.9): read for admins and recruiters only.
    const duplicates = seesFiles
      ? await duplicatesOf(ctx, candidateId, job, new Map(applicants.map((a) => [a.personId, a.displayName] as const)))
      : undefined;
    // AIV-P1-325: a result citing nothing is assessed but not a score: no rank, match or status line, and no CV status
    // (its assessment is done). Its rows below still say "No evidence is cited for this competency yet".
    const fit: Fit = row.notYetScored
      ? { status: 'not_scored' }
      : {
          status: 'scored',
          // The band's positions, as the ranking and "Across your jobs" state them (AIV-P2-164).
          ...tiedRank(row, bandPositions(onJob)),
          backedScore: row.backedScore,
          upperBound: row.upperBound,
          meetsNeed: row.meetsNeed,
          competencyCount: row.competencyCount,
          // Everyone the ranking page lists, so "#1 of 4" matches it; those with no assessment are said apart (AIV-P1-488).
          ranked: listedCount(applicants),
          notAssessed: listedCount(applicants) - assessedOnJob.length,
          // Claims that widen "up to": a CV line counted on another competency is one claim, not two (AIV-P1-285).
          openClaims: results.filter((c) => (c.countedLevel ?? c.claimedLevel) > c.proven.level).length,
          // From the rows `listRanking` authorised above: the same rule and rows as the ranking's own line.
          ...(removed ? { removed: true as const } : { glance: glanceStatus(row, onJob) }),
        };
    const readings = await getEvidence().listCodeReadings(ctx, candidateId, job);
    const guides =
      readings.length && ranking.rubricVersionId
        ? await getJobs().competencyGuidesFor(ctx, ranking.rubricVersionId)
        : [];
    const comparisons = await getEvidence().listComparisons(ctx, candidateId, job);
    const declined = new Set(await getEvidence().listDeclined(ctx, candidateId, job));
    return {
      ...base,
      // The word beside their name is the counts' own rule (AIV-P1-782): an empty result on no CV is no assessment.
      ...(assessedOnJob.some((r) => r.candidateId === candidateId) && { assessed: true as const }),
      ...(readings.length && {
        codeReadings: codeReadingViews(readings, new Map(guides.map((g) => [g.competencyId, g.guide])), evidence),
      }),
      fit,
      ...(latest?.rubricVersionId === ranking.rubricVersionId &&
        latest.policyVersion === 3 && {
          skillSources: Object.fromEntries(
            (latest.skillScore?.rows ?? []).flatMap((r) =>
              r.citations.flatMap((c) => {
                const item = evidence.find((i) => i.id === c.itemId);
                if (!item) return [];
                return [
                  [
                    c.itemId + ':' + c.start,
                    {
                      name: citation(item.source, item.excerptSpan),
                      limit: item.limit,
                      ...(seesFiles && { quote: item.excerpt.slice(c.start, c.end) }),
                    },
                  ],
                ];
              }),
            ),
          ),
          ...(latest.skillScore && { skillGaps: await skillGapsOf(ctx, job, candidateId, latest.skillScore.rows) }),
          skillScore: latest.skillScore
            ? {
                rows: latest.skillScore.rows,
                covered: latest.skillScore.covered,
                confidence: latest.skillScore.confidence,
                backedScore: latest.skillScore.backedScore,
                upperBound: latest.skillScore.upperBound,
              }
            : null,
        }),
      resultId: latest?.rubricVersionId === ranking.rubricVersionId ? latest.id : null,
      // Asked below, once this transaction has closed.
      explanation: null,
      // With no storage account no file can be opened, so no file link is drawn.
      competencies: evidenceCards(
        results,
        names,
        evidence,
        seesFiles && getFiles() !== null,
        duplicates,
        references,
        comparisons,
        true,
      ),
      // As `candidate.create` allows: admins and recruiters; evidence checks it again (AIV-P2-063).
      ...(seesFiles && { canResolveContradictions: true as const }),
      ...(seesFiles && evidence.some((i) => isReferable(i, job)) && { referenceHref: referenceHref(candidateId, job) }),
      needs: needRows(results, names, evidence).map((need) =>
        declined.has(need.competencyId) ? { ...need, notShared: true as const } : need,
      ),
      notes: seesFiles ? await notesOf(ctx, evidence) : [],
      // From the evidence already read above; a job-scoped member gets the count, not the CV's lines (AGENTS.md 1.9).
      cvFacts: cvFacts(evidence, seesFiles),
      // A result citing nothing says why when its CV gave nothing (AIV-P1-468); one still in progress says nothing more.
      cv: row.notYetScored ? notInProgress(cv(true)) : null,
    };
  });
  if (!result) return null;
  const profile = result.value;
  if (typeof profile === 'string' || profile.fit.status !== 'scored') return profile;
  // Not awaited: the score and evidence show while the model writes, and the explanation streams in (AIV-P1-779).
  const explanation = explanationOf(workspaceId, candidateId, job);
  // A refusal it rethrows is raised where the page reads it; this only stops Node calling it unhandled before then.
  explanation.catch(() => {});
  return { ...profile, explanation };
}

/** Each required skill's state and what was asked of it (AIV-P1-564), as the evidence module says who may read it. */
async function skillGapsOf(ctx: WorkspaceContext, jobId: string, candidateId: string, rows: readonly SkillRow[]) {
  const asked = await getEvidence().listSkillAsks(ctx, jobId, [candidateId]);
  return Object.fromEntries(
    rows.map((row) => {
      const before = asked.find((a) => a.skillId === row.id);
      return [
        row.id,
        {
          state: skillGapState(row, before),
          gap: isSkillGap(row),
          asked: before ? { state: before.state, at: before.at } : null,
        },
      ];
    }),
  );
}

/**
 * The ranking explanation, asked after the profile's transaction has closed: the assessment module reads, asks the model
 * with no transaction open, then stores, each step in a short transaction of its own (AIV-P1-421), so a slow model holds
 * no pooled connection. The steps run in the workspace the profile was read in, even if the member switched since. A
 * failure of these steps (a pool timeout, a database error) other than a refusal shows the profile with "Explanation
 * unavailable, try again"; a model failure gives the template, as before (AIV-P1-033).
 */
async function explanationOf(workspaceId: string, candidateId: string, jobId: string): Promise<ProfileExplanation> {
  try {
    const explanation = await getAssessment().explainRanking(workspaceSteps(workspaceId), candidateId, jobId);
    return explanation && { source: explanation.source, statements: explanation.statements };
  } catch (error) {
    unstable_rethrow(error);
    // The name only: an error's detail could repeat a statement or an excerpt (AGENTS.md 1.2).
    log.warn(
      { area: 'evidence-profile', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'ranking explanation failed',
    );
    return 'unavailable';
  }
}
