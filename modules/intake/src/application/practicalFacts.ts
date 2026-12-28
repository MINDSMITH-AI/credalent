// An application's practical facts (AIV-P2-163): set by a member on the profile, and by the candidate on the apply page
// and in the request form (`recordCandidateFacts`, which only the candidate's own paths reach), read beside the evidence. Nothing here scores, ranks, triggers an
// assessment or publishes an event (AGENTS.md 1.5, 1.6).
import type { Tx } from '@credalent/db';
import {
  ForbiddenError,
  missingJobRecord,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { IntakeError } from '../domain/application.ts';
import {
  changedFactFields,
  givenFacts,
  nextSources,
  NO_PRACTICAL_FACTS,
  practicalFactsSchema,
  type FactField,
  type FactSource,
  type FactSources,
  type PracticalFacts,
  type PracticalFactsInput,
} from '../domain/practicalFacts.ts';

/** One application's facts as stored, with who gave each value. Candidate personal data: never logged (AGENTS.md 1.2). */
export type StoredPracticalFacts = PracticalFacts & { applicationId: string; sources: FactSources };

export type PracticalFactsStore = {
  find(workspaceId: string, applicationId: string): Promise<StoredPracticalFacts | null>;
  listForJob(workspaceId: string, jobId: string): Promise<StoredPracticalFacts[]>;
  /** Inserts or replaces the application's row. */
  save(workspaceId: string, facts: StoredPracticalFacts): Promise<void>;
};

export type PracticalFactsPorts = {
  storeFor(tx: Tx): PracticalFactsStore;
  findApplication(tx: Tx, workspaceId: string, applicationId: string): Promise<{ jobId: string } | null>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Writes `application.facts.updated` with the changed fields' names, never their values, in `ctx.tx`, last. */
  auditFactsUpdated(
    ctx: WorkspaceContext,
    entry: { applicationId: string; jobId: string; source: FactSource; fields: FactField[] },
  ): Promise<void>;
  now(): Date;
};

export function practicalFactsUseCases({
  storeFor,
  findApplication,
  jobResource,
  authorize,
  auditFactsUpdated,
  now,
}: PracticalFactsPorts) {
  /** The application's job, authorised for `action`; the job comes from the stored application, never the request. */
  async function applicationJob(ctx: WorkspaceContext, applicationId: string, action: Action) {
    const application = await findApplication(ctx.tx, ctx.workspaceId, applicationId);
    if (!application) throw missingJobRecord(ctx, new IntakeError('application_not_found'));
    const job = await jobResource(ctx, application.jobId);
    if (!job) throw new ForbiddenError();
    await authorize(ctx, action, job);
    return job;
  }

  return {
    async setPracticalFacts(ctx: WorkspaceContext, applicationId: string, raw: PracticalFactsInput): Promise<void> {
      const facts = practicalFactsSchema.parse(raw);
      // SAFETY: a member's save is always the recruiter's: "From the candidate" comes only from `recordCandidateFacts`.
      const source: FactSource = 'recruiter';
      // SAFETY: admins and recruiters on the job only; hiring owners and interviewers are refused (AIV-P2-163).
      const job = await applicationJob(ctx, applicationId, 'candidate.create');
      const store = storeFor(ctx.tx);
      const before = await store.find(ctx.workspaceId, applicationId);
      const fields = changedFactFields(before ?? NO_PRACTICAL_FACTS, facts);
      if (fields.length === 0) return;
      const given = { source, by: ctx.userId, at: now().toISOString() };
      await store.save(ctx.workspaceId, {
        ...facts,
        applicationId,
        sources: nextSources(before?.sources ?? {}, facts, fields, given),
      });
      // The audit write is the last statement before commit (AGENTS.md 3.6).
      await auditFactsUpdated(ctx, { applicationId, jobId: job.jobId, source, fields });
    },

    async getPracticalFacts(ctx: WorkspaceContext, applicationId: string): Promise<StoredPracticalFacts | null> {
      await applicationJob(ctx, applicationId, 'candidate.view');
      return storeFor(ctx.tx).find(ctx.workspaceId, applicationId);
    },

    async listPracticalFacts(ctx: WorkspaceContext, jobId: string): Promise<StoredPracticalFacts[]> {
      const job = await jobResource(ctx, jobId);
      if (!job) throw new IntakeError('job_not_found');
      await authorize(ctx, 'candidate.view', job);
      return storeFor(ctx.tx).listForJob(ctx.workspaceId, job.jobId);
    },
  };
}

export type CandidateFactsPorts = {
  storeFor(tx: Tx): PracticalFactsStore;
  findForPersonAndJob(tx: Tx, workspaceId: string, personId: string, jobId: string): Promise<{ id: string } | null>;
  /** Writes `application.facts.updated` as the candidate, with the changed fields' names, never their values. */
  audit(
    scope: { tx: Tx; workspaceId: string },
    entry: { applicationId: string; jobId: string; personId: string; fields: FactField[] },
  ): Promise<void>;
  now(): Date;
};

/**
 * The candidate's own practical facts (AIV-P2-163): from the apply page, in the application's transaction, and from the
 * request form's "Practical facts" block, in the portal's send. Not authorised itself: only the candidate's own paths
 * call it, so no member's save can read "From the candidate". Only what she gave is written (`givenFacts`), each changed
 * value as `candidate`, by her person id; audited last with the changed fields' names. The changed fields; none written
 * or audited when nothing changed, or when the person has no application to the job.
 */
export async function recordCandidateFacts(
  ports: CandidateFactsPorts,
  scope: { tx: Tx; workspaceId: string },
  { personId, jobId }: { personId: string; jobId: string },
  raw: PracticalFactsInput,
): Promise<FactField[]> {
  const given = practicalFactsSchema.parse(raw);
  const application = await ports.findForPersonAndJob(scope.tx, scope.workspaceId, personId, jobId);
  if (!application) return [];
  const store = ports.storeFor(scope.tx);
  const before = await store.find(scope.workspaceId, application.id);
  const facts = givenFacts(before ?? NO_PRACTICAL_FACTS, given);
  const fields = changedFactFields(before ?? NO_PRACTICAL_FACTS, facts);
  if (fields.length === 0) return [];
  const by = { source: 'candidate' as const, by: personId, at: ports.now().toISOString() };
  await store.save(scope.workspaceId, {
    ...facts,
    applicationId: application.id,
    sources: nextSources(before?.sources ?? {}, facts, fields, by),
  });
  // The audit write is the last statement before commit (AGENTS.md 3.6).
  await ports.audit(scope, { applicationId: application.id, jobId, personId, fields });
  return fields;
}
