// The composed read behind "Add from your candidates" (AIV-P2-155). No model: this file has no AI port.
import { ForbiddenError, JOBS_IN_REACH, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import type { EvidenceContract } from '@credalent/evidence';
import type { JobsContract } from '@credalent/jobs';
import { eligibility, type Eligibility, type MatchingApplication, type MatchingPerson } from '../domain/matching.ts';
import type { AssessmentStore } from './assessment.ts';

/**
 * Narrow views of the other modules' contracts. Candidates, intake and decisions are named by shape, not imported:
 * decisions depends on this module.
 */
export type MatchingPorts = {
  storeFor: (tx: WorkspaceContext['tx']) => Pick<AssessmentStore, 'assessedOnVersions'>;
  authorize: WorkspacesContract['authorize'];
  jobs: Pick<JobsContract, 'jobsFor' | 'listJobs' | 'listCompetencyTerms'>;
  evidence: Pick<EvidenceContract, 'listNoRelatedSkills'>;
  candidates: { listConsiderable(ctx: WorkspaceContext): Promise<MatchingPerson[]> };
  intake: {
    listApplicationsOfPeople(ctx: WorkspaceContext, personIds: string[]): Promise<MatchingApplication[]>;
    listPersonIds(ctx: WorkspaceContext, which: 'applied'): Promise<string[]>;
  };
  decisions: { listHiredCandidateIds(ctx: WorkspaceContext): Promise<string[]> };
};

export function matchingUseCases(ports: MatchingPorts) {
  return {
    async listEligible(ctx: WorkspaceContext, jobId: string): Promise<Eligibility> {
      // SAFETY: no job named on purpose: a job-scoped role is refused before any name is read (AGENTS.md 1.3).
      // SAFETY: mutation check: removed this authorize -> matching.test.ts "reads nothing for a refused role" failed
      // A recruiter in a group reads the people they reach, each on the jobs they see only (ADR-029 point 11): every
      // read below is narrowed to those, so another group's job, its stage and its hire are never part of the answer.
      await ports.authorize(ctx, 'candidate.view', JOBS_IN_REACH);
      const [job] = (await ports.jobs.jobsFor(ctx, 'job.view', [jobId])).values();
      if (!job) throw new ForbiddenError();
      const people = await ports.candidates.listConsiderable(ctx);
      const idsOf = new Map(people.map((p) => [p.id, [p.id, ...p.mergedIds]]));
      const all = [...idsOf.values()].flat();
      const competencies = (await ports.jobs.listCompetencyTerms(ctx, [jobId])).values().next().value ?? [];
      const version = job.approvedVersionId;
      const assessed = version
        ? await ports.storeFor(ctx.tx).assessedOnVersions(ctx.workspaceId, [{ jobId, rubricVersionId: version }])
        : new Map<string, string[]>();
      return eligibility({
        jobId,
        openJobIds: new Set((await ports.jobs.listJobs(ctx)).filter((j) => j.stage !== 'closed').map((j) => j.id)),
        people,
        applications: await ports.intake.listApplicationsOfPeople(ctx, all),
        appliedIds: new Set(await ports.intake.listPersonIds(ctx, 'applied')),
        hiredIds: new Set(await ports.decisions.listHiredCandidateIds(ctx)),
        assessedIds: new Set([...assessed.values()].flat()),
        unrelated: await ports.evidence.listNoRelatedSkills(ctx, idsOf, competencies),
      });
    },
  };
}
