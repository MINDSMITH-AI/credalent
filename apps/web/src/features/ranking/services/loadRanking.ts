import 'server-only';
import { evidenceQuotaReached } from '@/server/features';
import type { JobRanking } from '@credalent/assessment';
import { CandidateError, UNNAMED_APPLICANT, type PersonMergeSummary } from '@credalent/candidates';
import { currentInterviewsOf } from '@/features/application-state';
import { IntakeError, type Source, type Stage } from '@credalent/intake';
import { log } from '@credalent/observability';
import { isAdmin, recruits, ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { enabledFlags } from '@/server/flags';
import { getCandidates } from '@/server/people';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { messageHref } from '@/features/message-candidates/domain/message.ts';
import { citation } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { rereadState, type RereadState } from '@/features/evidence-profile/domain/reread.ts';
import {
  cvView,
  gaveNothing,
  waitingAtQuota,
  IN_PROGRESS,
  type CvView,
} from '@/features/evidence-profile/domain/cvStatus.ts';
import type { MergeSide, RowDuplicates } from '../domain/duplicates.ts';
import { tellApart } from '../domain/tellApart.ts';
import { offJob, toCandidateRows, withInterview, type RankingData } from '../domain/ranking.ts';
import { bulkActionsFor } from '../domain/selection.ts';

/**
 * The applicants' duplicates (AIV-P1-018), for admins and recruiters only: the merged count, the newest undoable merge
 * (admins), and every possible duplicate, contact matches first (AIV-P1-474), each with the preview of what a merge
 * combines: both records' emails, phones and files (AIV-P1-475). Keyed by person id. Contact details and file names go
 * to the page only, never to a log line (AGENTS.md 1.2).
 */
async function duplicatesOf(ctx: WorkspaceContext, jobId: string, personIds: string[], ranking: JobRanking) {
  const found = new Map<string, RowDuplicates>();
  // A recruiter in a group is shown duplicates among the people they reach only (ADR-029 point 11, AIV-P2-219): the
  // candidates module compares no one else.
  if (!recruits(ctx.role)) return found;
  const candidates = getCandidates();
  const scores = new Map(
    (ranking.status === 'ranked' ? ranking.rows : []).flatMap((r) =>
      r.notYetScored ? [] : [[r.candidateId, { backed: r.backedScore, upTo: r.upperBound }] as const],
    ),
  );
  let titles: Map<string, string> | undefined;
  /** One side of the preview; `survivor` is the other side's applications, for the jobs both applied to. */
  const side = async (
    { personId, displayName, emails, phones, applications, evidenceSources }: PersonMergeSummary,
    survivor?: PersonMergeSummary,
  ): Promise<MergeSide> => {
    titles ??= new Map((await getJobs().listJobs(ctx)).map((j) => [j.id, j.title]));
    const files = applications.flatMap((a) => a.files);
    // With no storage account there is no file to name; the preview then lists the file without its name.
    const store = files.length ? getFiles()?.files : undefined;
    const names = store
      ? await store.fileNames(ctx, [...new Set(files.map((f) => f.fileId))])
      : new Map<string, string>();
    return {
      name: displayName,
      emails,
      phones,
      files: files.map(({ fileId, receivedAt }) => ({ fileId, name: names.get(fileId) ?? null, receivedAt })),
      // Intake's stages and channels are its STAGES and SOURCES; the summary keeps them as plain strings across the
      // module boundary.
      applications: applications.map((a) => ({
        job: titles?.get(a.jobId) ?? '',
        stage: a.stage as Stage,
        sources: a.sources as Source[],
        // Both applied to this job: the applications become the survivor's one, at the survivor's stage.
        keepsStage: (survivor?.applications.find((s) => s.jobId === a.jobId)?.stage as Stage | undefined) ?? null,
      })),
      evidenceSources,
      score: scores.get(personId) ?? null,
    };
  };
  for (const report of await candidates.detectDuplicates(ctx, personIds)) {
    const undoable = isAdmin(ctx.role) ? report.merged.findLast((m) => m.undoable) : undefined;
    if (report.possible.length === 0 && report.merged.length === 0) continue;
    const possible: RowDuplicates['possible'] = [];
    // shortcut: one preview (a few reads) per possible duplicate of each row; read them together if a ranking with
    // many same-named people is slow on Azure dev.
    for (const { personId, displayName, reasons } of report.possible) {
      const preview = await candidates.previewMerge(ctx, personId, report.personId).catch((error: unknown) => {
        // One of the two is also on a job a recruiter in a group does not see: an admin's to merge, no job named.
        if (error instanceof CandidateError && error.code === 'ask_admin') return null;
        throw error;
      });
      if (!preview) {
        possible.push({ personId, name: displayName, reasons, askAdmin: true as const });
        continue;
      }
      const survivor = await side(preview.survivor);
      possible.push({
        personId,
        name: displayName,
        reasons,
        // Where the earlier record is (AIV-P1-284): its first other job this member can see, never this one.
        from:
          survivor.applications.find((a, i) => a.job && preview.survivor.applications[i]?.jobId !== jobId)?.job ?? null,
        survivor,
        merged: await side(preview.merged, preview.survivor),
      });
    }
    found.set(report.personId, {
      personId: report.personId,
      mergedCount: report.merged.length,
      undo: undoable ? { mergeId: undoable.mergeId, name: undoable.displayName } : null,
      possible,
    });
  }
  return found;
}

/** What tells people of one name apart: addresses for admins and recruiters only (AGENTS.md 1.9), else when they came. */
async function apartOf(
  ctx: WorkspaceContext,
  applicants: readonly { personId: string; displayName: string | null; receivedAt: Date }[],
) {
  const people = applicants.map((a) => ({ personId: a.personId, name: a.displayName, addedAt: a.receivedAt }));
  const twins = [...tellApart(people).keys()];
  if (!twins.length || !recruits(ctx.role)) return tellApart(people);
  const known = await getCandidates().getPeople(ctx, twins);
  return tellApart(people.map((p) => ({ ...p, email: known.get(p.personId)?.emails[0] })));
}

const CHOSEN: readonly string[] = ['interview', 'round2_shortlist', 'not_advanced'];

/** Admins and recruiters: who may retry a CV or re-assess a candidate, as evidence authorises it. */
const mayAct = (ctx: WorkspaceContext) => recruits(ctx.role);

/**
 * Each applicant's CV state for the job (AIV-P1-165 §7), and for an admin or recruiter the CV's file name while no name
 * is read from it. Keyed by person id. The file name goes to the page only: never to a log line (AGENTS.md 1.2).
 */
export async function cvsOf(
  ctx: WorkspaceContext,
  job: { jobId: string; rubricApproved: boolean; open: boolean },
  applicants: { personId: string; displayName: string | null; cvReceived: boolean; held?: true }[],
): Promise<Map<string, { cv: CvView; fileName?: string; reread: RereadState | null; nothing: boolean }>> {
  const personIds = [...new Set(applicants.map((a) => a.personId))];
  const statuses = await getEvidence().listCvStatuses(ctx, job.jobId, personIds);
  const mayRetry = mayAct(ctx);
  const received = new Set(applicants.filter((a) => a.cvReceived).map((a) => a.personId));
  const held = new Set(applicants.filter((a) => a.held).map((a) => a.personId));
  const unnamed = new Set(applicants.filter((a) => a.displayName === UNNAMED_APPLICANT).map((a) => a.personId));
  const fileIds = statuses.flatMap((s) => (unnamed.has(s.candidateId) && s.cv?.fileId ? [s.cv.fileId] : []));
  // `file.upload`: admins and recruiters only; with no storage account there is no file to name. A recruiter in a
  // group is named only the files of people on the jobs they see: the files module narrows them (AIV-P2-219).
  const files = mayRetry && fileIds.length ? getFiles()?.files : undefined;
  const fileNames = files ? await files.fileNames(ctx, fileIds) : new Map<string, string>();
  const found = new Map(
    statuses.map((status) => {
      const fileName = status.cv?.fileId ? fileNames.get(status.cv.fileId) : undefined;
      return [
        status.candidateId,
        {
          cv: cvView(
            {
              ...status,
              cvReceived: received.has(status.candidateId),
              held: held.has(status.candidateId) || undefined,
            },
            job,
            mayRetry && job.open,
          ),
          ...(fileName && { fileName }),
          nothing: gaveNothing(status),
          reread: rereadState(
            { candidateId: status.candidateId, jobId: job.jobId },
            status.cv,
            held.has(status.candidateId),
          ),
        },
      ] as const;
    }),
  );
  // Asked only when a row would say it is being assessed.
  if ([...found.values()].some((v) => v.cv.state === 'assessing') && (await evidenceQuotaReached(ctx)))
    for (const [id, value] of found) found.set(id, { ...value, cv: waitingAtQuota(value.cv) });
  return found;
}

/**
 * The ranked candidates page (AIV-P1-034): the job's applicants from intake joined to assessment's ranking, both of
 * which check `candidate.view` on the job and the member's job scope. 'notFound' for a job the member cannot see or a
 * malformed id; null with no workspace. The log line carries ids and counts, never a name or a score.
 */
export async function loadRanking(jobId: string): Promise<RankingData | 'notFound' | null> {
  // The layout runs alongside this page, so a malformed id must not reach the database from here either.
  if (!z.uuid().safeParse(jobId).success) return 'notFound';
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
      const ranking = await getAssessment().listRanking(ctx, jobId);
      const job = await getJobs().getJob(ctx, jobId);
      // A closed job takes nothing new (AIV-P1-478): no action that adds or contacts, no merge, and no candidate read or
      // assessed again (AIV-P1-725). Each is also refused on the server.
      const open = job?.stage !== 'closed';
      const duplicates = open
        ? await duplicatesOf(ctx, jobId, [...new Set(applicants.map((a) => a.personId))], ranking)
        : new Map<string, RowDuplicates>();
      const interviews = await currentInterviewsOf(ctx);
      const apart = await apartOf(ctx, applicants);
      // Decided here from the member's role, not in the browser (AGENTS.md 1.3).
      const bulkActions = open ? bulkActionsFor(ctx.role, enabledFlags()) : [];
      const cvs = await cvsOf(ctx, { jobId, rubricApproved: ranking.status !== 'awaiting_rubric', open }, applicants);
      // "Re-assess" on a scored row, as evidence's `reassess` authorises (AGENTS.md 1.3).
      // The title an evidence request's message names (AIV-P1-036) and a new pack's default name (AIV-P1-290), for
      // members who may request evidence (the same roles who add to a pack).
      const jobTitle = bulkActions.includes('requestEvidence') ? job?.title : undefined;
      // Who removed an application (AIV-P1-465), by display name, never their email. shortcut: one identity read per
      // distinct member named, as the archive does; batch it through identity if a page names dozens.
      const removers = new Map<string, string | null>();
      for (const id of new Set(applicants.flatMap((a) => (a.removal ? [a.removal.by] : []))))
        removers.set(id, (await getIdentity().getUser(id, ctx))?.displayName ?? null);
      const base = {
        removers,
        apart,
        applicants,
        ranking,
        duplicates,
        bulkActions,
        interviews,
        cvs,
        mayReassess: mayAct(ctx),
        open,
        jobTitle,
      };
      // AIV-P2-159 for those not assessed yet: which must-haves each held CV mentions (no model call).
      const held = applicants.filter((a) => a.held && !offJob(a.stage)).map((a) => a.personId);
      const terms = mayAct(ctx) && held.length ? await getJobs().listMustHaveTerms(ctx, [jobId]) : null;
      const found = terms?.get(jobId)
        ? await getEvidence().listCvMentionsForJobs(
            ctx,
            new Map([[jobId, { candidateIds: held, mustHaves: terms.get(jobId) ?? [] }]]),
          )
        : null;
      const mentions = new Map(
        [...(found?.get(jobId) ?? [])].flatMap(([id, f]) =>
          f.mustHaves.length && (f.fromCv || cvs.get(id)?.cv.state === 'notAssessed')
            ? [[id, f.mustHaves] as const]
            : [],
        ),
      );
      if (ranking.status === 'awaiting_rubric') return { ...base, mentions, names: new Map<string, string>() };
      // Read only after listRanking authorised the job. The ranking is on the approved version; names from another
      // version are never shown against it.
      const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
      const names = new Map(
        rubric?.id === ranking.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
      );
      // shortcut: only members who may add to a pack read the packs, so a hiring owner's rows do not say "In shortlist
      // pack"; read them for `pack.view` too when the hiring owner's ranking needs it.
      const packs = bulkActions.includes('addToPack')
        ? (await getDecisions().listPacks(ctx, jobId))
            .filter((p) => p.status === 'ready')
            .map(({ id, name, candidateIds }) => ({ id, name, candidateIds }))
        : [];
      // The same version guard as the names: a newer guide's competencies are never listed against this ranking.
      const competencies = rubric?.id === ranking.rubricVersionId ? rubric.competencies.map((c) => c.name) : undefined;
      // AIV-P1-518: every row's quote in one read, only for a reason that rests on backed work.
      const refs = ranking.rows.flatMap(({ candidateId, cited: lead, notYetScored }) =>
        lead && !lead.claim && !notYetScored ? [{ candidateId, itemId: lead.itemId }] : [],
      );
      const quotes = new Map(
        (refs.length ? await getEvidence().citedExcerpts(ctx, jobId, refs) : []).map((e) => [
          e.candidateId,
          {
            itemId: e.itemId,
            text: e.excerpt,
            source: citation(e.source, e.excerptSpan),
            checkedAt: e.source.checkedAt,
          },
        ]),
      );
      // AIV-P2-163: each row's request status chip, for admins and recruiters (`evidence_request.view`), closed job too.
      const requests = mayAct(ctx)
        ? new Map((await getEvidence().listOpenRequests(ctx, jobId)).map((r) => [r.candidateId, r.state] as const))
        : undefined;
      return { ...base, mentions, ranking, names, packs, competencies, quotes, requests };
    });
    if (!result) return null;
    const {
      applicants,
      ranking,
      names,
      duplicates,
      bulkActions,
      interviews,
      cvs,
      mayReassess,
      open,
      jobTitle,
      removers,
      apart,
      mentions,
    } = result.value;
    const packs = 'packs' in result.value ? result.value.packs : [];
    const competencies = 'competencies' in result.value ? result.value.competencies : undefined;
    const quotes = 'quotes' in result.value ? result.value.quotes : undefined;
    const requests = 'requests' in result.value ? result.value.requests : undefined;
    const inPack = new Set(packs.flatMap((p) => p.candidateIds));
    const ranked = ranking.status === 'ranked' ? ranking.rows : [];
    log.info(
      {
        area: 'candidates',
        jobId,
        'credalent.intake.applications': applicants.length,
        'credalent.assessment.ranked': ranked.length,
      },
      'ranking listed',
    );
    return {
      jobId,
      awaitingRubric: ranking.status === 'awaiting_rubric',
      rows: toCandidateRows(applicants, ranked, (id) => names.get(id), duplicates, quotes).map((row) => {
        // A row with no evidence is assessed: its CV state says why only when the CV gave nothing (AIV-P1-468), never
        // that it is still being read or assessed.
        const { reread, nothing, ...read } = cvs.get(row.personId) ?? { reread: null, nothing: false, cv: undefined };
        const found = row.score || !read.cv ? undefined : read;
        const shown = row.noEvidence && !nothing && found && IN_PROGRESS.includes(found.cv.state) ? undefined : found;
        // A CV with nothing to read, or one the AI declined, offers "Ask for another CV" (AIV-P1-468, AIV-P1-776).
        const cv =
          (shown?.cv.state === 'unreadable' || shown?.cv.state === 'refused') && mayReassess && open
            ? { ...shown, cv: { ...shown.cv, anotherCv: messageHref(jobId, { selected: [row.id] }) } }
            : shown;
        const reassess =
          row.score && mayReassess && open
            ? { reassess: { kind: 'reassess' as const, candidateId: row.personId, jobId } }
            : {};
        // "Assess fully" for someone held, or a CV read and never assessed, on an open job (AIV-P2-161, AIV-P1-496).
        const assess =
          ranking.status === 'ranked' &&
          open &&
          mayReassess &&
          !row.score &&
          !row.noEvidence &&
          !offJob(row.stage) &&
          // Nothing to assess without a CV (AIV-P1-782): the row offers "Add CV".
          cv?.cv.state !== 'noCv' &&
          (row.held || cv?.cv.state === 'assessing')
            ? { assess: { candidateId: row.personId, jobId } }
            : {};
        const addCv = open && mayReassess && !row.score && !offJob(row.stage) && cv?.cv.state === 'noCv';
        const namesake = apart.get(row.personId);
        const mentioned = row.held && mentions.get(row.personId);
        const request = requests?.get(row.personId);
        const removal = row.removal && { removal: { ...row.removal, by: removers.get(row.removal.by ?? '') ?? null } };
        // A result citing nothing with no CV, or on one that gave nothing to read, is not an assessment (`gaveNothing`):
        // without the mark the row, and every count made from the rows, reads "not assessed yet".
        // Someone already chosen, interviewed or decided keeps their row in the ranked table, with its stage and actions.
        const chosen = inPack.has(row.personId) || CHOSEN.includes(row.stage) || interviews.has(row.id);
        const { noEvidence, ...rest } = row;
        return withInterview(
          {
            ...rest,
            ...(noEvidence && (chosen || !nothing) && { noEvidence, ...(nothing && { uncounted: true as const }) }),
            ...(inPack.has(row.personId) && { inPack: true as const }),
            ...(request && { request }),
            ...cv,
            ...reassess,
            ...(reread && (row.score || row.held) && mayReassess && open && { reread }),
            ...assess,
            ...(addCv && { addCv: true as const }),
            ...(namesake && { apart: namesake }),
            ...(mentioned && { mentions: mentioned }),
            ...removal,
          },
          interviews,
        );
      }),
      bulkActions,
      ...(mayReassess && { canExport: true as const, canRemove: true as const }),
      ...(mayReassess && open && { canAddFromCandidates: true as const }),
      ...(bulkActions.includes('addToPack') && { packs }),
      ...(jobTitle !== undefined && { jobTitle }),
      ...(competencies && { competencies }),
    };
  } catch (error) {
    if (error instanceof IntakeError || error instanceof ForbiddenError) return 'notFound';
    throw error;
  }
}
