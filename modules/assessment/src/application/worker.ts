import type { Tx } from '@credalent/db';
import type { EvidenceItemView } from '@credalent/evidence';
import { assessSkills, countsComment } from './skills.ts';
import { recordAssessment, type Ports, type ScoreCause } from './assessment.ts';
import { runFirstPass, type FirstPassPorts, type FirstPassRubric } from './firstPass.ts';

// shortcut: an English literal, as the notes in composition.ts; key it in en.json when audit notes are translated.
const COMMENT_NOTE = 'A quoted code comment no longer counts as work for a skill';

/** The worker's reads, in the consumer's workspace-scoped transaction; the worker's composition root wires them. */
export type WorkerPorts = Pick<Ports, 'storeFor' | 'auditScoreChange' | 'newId' | 'now'> &
  FirstPassPorts & {
    /**
     * Whether a match run listed the person for the job (AIV-P2-021): `only`, not on the job; `added`, on it since;
     * null, never matched.
     */
    matched(tx: Tx, workspaceId: string, jobId: string, candidateId: string): Promise<'only' | 'added' | null>;
    /** The job's approved rubric version (the jobs module's `createApprovedRubricReads`); null when none is approved. */
    approvedRubric(tx: Tx, workspaceId: string, jobId: string): Promise<FirstPassRubric | null>;
    /** The candidate's evidence for the job (the evidence module's `readEvidenceForJobAsSystem`). */
    evidenceForJob(tx: Tx, workspaceId: string, candidateId: string, jobId: string): Promise<EvidenceItemView[]>;
  };

/**
 * Assesses each candidate for the job against its approved rubric version, as the system (AIV-P1-031), and makes the
 * first pass on the stored result (AIV-P1-020). With no approved version nothing is assessed and no first pass runs: a
 * draft or a version sent for approval never scores anyone. `mappedVersionId`
 * is the version an evidence mapping was made against: when another version is approved since, the mapping for that
 * one follows, so this stale one is skipped rather than scored against competencies it never saw.
 */
export async function assessForJob(
  ports: WorkerPorts,
  tx: Tx,
  workspaceId: string,
  jobId: string,
  candidateIds: readonly string[],
  cause: ScoreCause,
  mappedVersionId?: string,
): Promise<void> {
  const approved = await ports.approvedRubric(tx, workspaceId, jobId);
  if (!approved || (mappedVersionId !== undefined && mappedVersionId !== approved.id)) return;
  const rubric = { versionId: approved.id, competencies: approved.competencies };
  // shortcut: every candidate of a job in one transaction (RubricApproved.v1 without evidence mapping): if it holds the
  // candidates' locks past lock_timeout (10 s), other messages for them fail with 55P03 and retry, and one failure rolls
  // back the whole job; fan out one message per candidate, as evidence mapping does, if pilot jobs show either.
  for (const candidateId of candidateIds) {
    // Locked before the evidence is read, so a run that read older evidence can never store after a newer one.
    await ports.storeFor(tx).lock(workspaceId, candidateId, jobId);
    const evidence = await ports.evidenceForJob(tx, workspaceId, candidateId, jobId);
    // shortcut: no `assessment.changed` event: nothing consumes one yet; its first consumer, the score history on the
    // profile (AIV-P1-046), publishes it here with the before and after backed score when recordAssessment is `changed`.
    const matched = await ports.matched(tx, workspaceId, jobId, candidateId);
    const last = await ports.storeFor(tx).latest(workspaceId, candidateId, jobId);
    // Anyone matched and now on the job, by any route (AIV-P2-156's "Add to job", an accepted invitation, a later
    // application): an unchanged result makes no model call, so its first pass has no summary line. shortcut: none until
    // their score next changes; write it on request if recruiters miss it.
    const shown = matched === 'added' ? last : null;
    const skillScore = await assessSkills(ports, tx, workspaceId, jobId, candidateId, approved, evidence, last);
    const note = [cause.note, countsComment(last?.skillScore, evidence) && COMMENT_NOTE].filter(Boolean).join('; ');
    await recordAssessment(
      ports,
      { tx, workspaceId, userId: null },
      { candidateId, jobId, rubric, evidence, cause: { ...cause, ...(note && { note }) } },
      // SAFETY: mutation check: ran for everyone -> match-run.test.ts "joins nobody" failed
      // SAFETY: mutation check: kept the model for an unchanged added result -> match-run.test.ts "no model call" failed
      matched === 'only'
        ? undefined
        : (result) =>
            runFirstPass(result.id === shown?.id ? { ...ports, ai: undefined } : ports, tx, workspaceId, {
              result,
              rubric: approved,
              evidence,
            }),
      skillScore,
    );
  }
}
