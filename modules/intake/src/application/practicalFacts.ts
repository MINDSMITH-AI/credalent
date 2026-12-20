// An application's practical facts (AIV-P2-163): set by a member on the profile (and, with later layers, by the
// candidate on the apply page and in the request form), read beside the evidence. Nothing here scores, ranks, triggers an
// assessment or publishes an event (AGENTS.md 1.5, 1.6).
import type { Tx } from '@credalent/db';
import { ForbiddenError, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { IntakeError } from '../domain/application.ts';
import {
  changedFactFields,
  FACT_SOURCES,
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

const sourceSchema = z.enum(FACT_SOURCES);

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
    if (!application) throw new IntakeError('application_not_found');
    const job = await jobResource(ctx, application.jobId);
    if (!job) throw new ForbiddenError();
    await authorize(ctx, action, job);
    return job;
  }

  return {
    async setPracticalFacts(
      ctx: WorkspaceContext,
      applicationId: string,
      raw: PracticalFactsInput,
      rawSource: FactSource,
    ): Promise<void> {
      const facts = practicalFactsSchema.parse(raw);
      // shortcut: any caller allowed to write may say `candidate`, which the panel then reads as "From the candidate";
      // the only caller is the profile's action, which passes `recruiter`. The candidate's own paths (apply page,
      // request form: AIV-P2-163 layers c and e) must pass `candidate` only from the candidate's own context.
      const source = sourceSchema.parse(rawSource);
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
