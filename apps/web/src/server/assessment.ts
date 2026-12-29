import 'server-only';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment, readAssessmentAsSystem } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { readPersonAsSystem } from '@credalent/candidates/composition';
import { cvNamesAsSystem, readEvidenceForJobAsSystem, readJobEvidenceAsSystem } from '@credalent/evidence/composition';
import { createApprovedRubricReads } from '@credalent/jobs/composition';
import { createApplicationReads, createCandidateJobResolver } from '@credalent/intake/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { aiOrUnavailable, getAi } from './ai';
import { getDb } from './db';
import { env } from './env';
import { getEvidence } from './evidence';
import { getInterviews } from './interviews';
import { getCatalogue, getJobs } from './jobs';
import { getWorkspaces } from './workspace';

const evidenceOf = (ctx: WorkspaceContext, candidateId: string, jobId: string) =>
  getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId);

// The person's identifiers the AI client replaces in every source (ADR-006 point 7).
const identifiersOf = async (ctx: WorkspaceContext, candidateId: string) => {
  const person = await readPersonAsSystem(ctx.tx, ctx.workspaceId, candidateId);
  // The intake placeholder is no name: redacting it would hide nothing. No person: no identifiers, the call fails closed.
  return person
    ? {
        names: [
          ...(person.unnamed ? [] : [person.displayName]),
          ...(await cvNamesAsSystem(ctx.tx, ctx.workspaceId, candidateId)),
        ],
        emails: person.emails,
        phones: person.phones,
      }
    : undefined;
};

/**
 * The candidate's code readings the interview questions may cite (AIV-P1-191), with each competency's anchors: only for
 * a job a person turned the reading on for (owner, 6 Dec 2026). `listCodeReadings` authorises the job again.
 */
export async function codeRead(ctx: WorkspaceContext, candidateId: string, jobId: string) {
  if (!(await getJobs().getJob(ctx, jobId))?.codeReading) return [];
  const readings = await getEvidence().listCodeReadings(ctx, candidateId, jobId);
  if (!readings.length) return [];
  const guides = await createApprovedRubricReads().rubricGuides(ctx.tx, ctx.workspaceId, jobId);
  return readings.flatMap(({ competencyId, sourceId, commitSha, status, findings }) => {
    const anchors = guides.get(competencyId)?.anchors;
    return status === 'read' && anchors ? [{ competencyId, sourceId, commitSha, anchors, findings }] : [];
  });
}

let assessment: AssessmentContract | undefined;
/** The app's one assessment module instance (AIV-P1-034 reads the ranking); every call takes the request context. */
export const getAssessment = (): AssessmentContract =>
  (assessment ??= createAssessment(
    getWorkspaces(),
    createAudit(getDb()),
    getJobs(),
    undefined,
    createCandidateJobResolver(getJobs()),
    createApplicationReads().candidatesForJobs,
    {
      // Lazy: building the module must not need AI configuration (an unconfigured app still lists rankings).
      ai: aiOrUnavailable('assessment.explainRanking'),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      evidence: evidenceOf,
      identifiersOf,
    },
    // Interview-based score changes (AIV-P1-117), which a confirmed meeting summary ends in (AIV-P1-115). The interview
    // is read as the member may see it; called lazily, so the two modules build in either order.
    {
      evidenceForJob: readEvidenceForJobAsSystem,
      interviewOf: (ctx, interviewId) => getInterviews().getInterview(ctx, interviewId),
    },
    // Suggested interview questions (AIV-P1-113), lazy as the explanation is: an unconfigured app answers "failed".
    {
      ai: aiOrUnavailable('assessment.suggestQuestions'),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      evidence: evidenceOf,
      identifiersOf,
      changes: async (ctx, candidateId, jobId) =>
        (await getEvidence().getEvidenceMapping(ctx, candidateId, jobId))?.changes ?? [],
      codeRead,
      jobOf: async (ctx, jobId) => {
        const job = await getJobs().getJob(ctx, jobId);
        if (!job) return null;
        // A rubric's pack competencies name their domain pack; the published catalogue has its name.
        const key = (await getJobs().getApprovedRubric(ctx, jobId))?.competencies.find((c) => c.packKey)?.packKey;
        const pack = key ? (await getCatalogue().getPublishedCatalogue()).packs.find((p) => p.key === key) : undefined;
        return { title: job.title, domainPack: pack?.label.en ?? null };
      },
    },
    // A comparison's trade-offs (AIV-P1-047), lazy as the explanation is: an unconfigured app answers "unavailable".
    {
      ai: aiOrUnavailable('assessment.compareTradeoffs'),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      evidence: evidenceOf,
      identifiersOf,
    },
    // Feedback on a meeting summary's proposals (AIV-P1-126); lazy, as the interview read above.
    (ctx, summaryId, competencyId) => getInterviews().proposalSubject(ctx, summaryId, competencyId),
    // The job's evidence by competency (AIV-P1-105): its ranked candidates' evidence in one read.
    readJobEvidenceAsSystem,
    calibrateWithAi(),
    // The suggested scoring guide change on Calibrate (AIV-P2-072), lazy as the explanation is: an unconfigured app
    // answers "No scoring guide change suggested."
    {
      ai: aiOrUnavailable('assessment.suggestRubricChange'),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      identifiersOf,
    },
  ));

// shortcut: drafts are sealed with the newest session secret only, so a view confirmed across a secret rotation is
// stored as the person's; verify with every listed secret if rotations come often.
const sealSecret = () => env().auth?.secret[0];

// "Calibrate with AI" (AIV-P2-142), lazy as the explanation is; its draft seals derive from the session secret.
function calibrateWithAi() {
  const secret = sealSecret();
  return secret
    ? {
        ai: aiOrUnavailable('assessment.draftCalibration'),
        approvedRubric: createApprovedRubricReads().approvedRubric,
        evidence: evidenceOf,
        identifiersOf,
        sealSecret: secret,
      }
    : undefined;
}

/**
 * Whether "Calibrate with AI" can run here (AIV-P2-142): a session secret to seal its drafts and a model to ask. Off,
 * the page shows no button, so no dead control reaches a recruiter.
 */
export function canDraftCalibration(): boolean {
  if (sealSecret() === undefined) return false;
  try {
    // The client the draft uses, by the same rule (a fake model outside local, dev and test throws here too).
    getAi();
    return true;
  } catch {
    return false;
  }
}

/**
 * One stored assessment by id, unauthorised: only for a read the caller has already authorised, such as a decision
 * pack member's snapshot after `getPack` authorised the pack's job (AIV-P2-011).
 */
export const readSnapshotAsSystem = (ctx: WorkspaceContext, assessmentId: string) =>
  readAssessmentAsSystem(ctx.tx, ctx.workspaceId, assessmentId);
