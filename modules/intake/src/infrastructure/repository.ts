import { anyOf } from '@credalent/db/any-of';
import { inWholeWorkspace } from '@credalent/db/tenant-policy';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import { enqueue } from '@credalent/db/outbox';
import { z } from 'zod';
import { ApplicationReleasedV1 } from '../contracts/index.ts';
import type { IntakeStore } from '../application/applications.ts';
import type { InvitationStore } from '../application/invitations.ts';
import type { PracticalFactsStore, StoredPracticalFacts } from '../application/practicalFacts.ts';
import type { SheetStore } from '../application/sheetImports.ts';
import type { UploadLinkStore } from '../application/uploadLinks.ts';
import {
  ADD_ID_PREFIX,
  assertMayMove,
  NOT_YET_ASSESSED,
  STAGES,
  withdrawable,
  type Source,
  type Stage,
} from '../domain/application.ts';
import { CHANNEL_WORDING_KEY } from '../domain/channel.ts';
import {
  application,
  applicationSource,
  channelArrival,
  channelSwitch,
  outlookConnection,
  outlookLink,
  importBatch,
  jobInvitation,
  outbox,
  practicalFacts,
  sheetImport,
  uploadLink,
} from './schema.ts';

/** Marks one application held (AIV-P2-160), for the demo seed only. */
export async function holdApplication(tx: Tx, workspaceId: string, applicationId: string): Promise<void> {
  await tx
    .update(application)
    .set({ held: true })
    .where(and(eq(application.workspaceId, workspaceId), eq(application.id, applicationId)));
}

/**
 * The intake store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer; row-level
 * security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function intakeStore(tx: Tx): IntakeStore {
  return {
    async insertOrGetApplication(values) {
      // ON CONFLICT waits for a concurrent insert of the same person and job, so two arrivals at once share one row.
      const [inserted] = await tx
        .insert(application)
        .values(values)
        .onConflictDoNothing({ target: [application.workspaceId, application.personId, application.jobId] })
        .returning();
      if (inserted) return inserted;
      const [existing] = await tx
        .select()
        .from(application)
        .where(
          and(
            eq(application.workspaceId, values.workspaceId),
            eq(application.personId, values.personId),
            eq(application.jobId, values.jobId),
          ),
        );
      if (!existing) throw new Error('application conflict but no application for this person and job');
      return existing;
    },
    async insertSource(values) {
      await tx.insert(applicationSource).values(values);
    },
    async filesOfPerson(workspaceId, personId) {
      const rows = await tx
        .select({ jobId: application.jobId, fileIds: applicationSource.fileIds })
        .from(applicationSource)
        .innerJoin(
          application,
          and(
            eq(application.workspaceId, applicationSource.workspaceId),
            eq(application.id, applicationSource.applicationId),
          ),
        )
        .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
        .orderBy(asc(applicationSource.receivedAt), asc(applicationSource.id));
      return rows.flatMap(({ jobId, fileIds }) => fileIds.map((fileId) => ({ fileId, jobId })));
    },
    async filesOnSources(workspaceId, fileIds) {
      if (fileIds.length === 0) return [];
      const rows = await tx
        .select({ fileIds: applicationSource.fileIds })
        .from(applicationSource)
        .where(and(eq(applicationSource.workspaceId, workspaceId), arrayOverlaps(applicationSource.fileIds, fileIds)));
      const asked = new Set(fileIds);
      return rows.flatMap((r) => r.fileIds.filter((id) => asked.has(id)));
    },
    async insertBatch(values) {
      // The id is the save's idempotency key: a second confirm of the same save waits for the first, then inserts nothing.
      // The id comes from the browser and the key is global, so a guessed id of another workspace's batch also reads as
      // added: one bit about a random uuid, and only the guesser's own save is refused.
      const inserted = await tx
        .insert(importBatch)
        .values(values)
        .onConflictDoNothing()
        .returning({ id: importBatch.id });
      return inserted.length > 0;
    },
    listForPeople(workspaceId, personIds) {
      if (personIds.length === 0) return Promise.resolve([]);
      return tx
        .select({
          personId: application.personId,
          jobId: application.jobId,
          submittedToClientAt: application.submittedToClientAt,
        })
        .from(application)
        .where(and(eq(application.workspaceId, workspaceId), inArray(application.personId, personIds)))
        .orderBy(asc(application.receivedAt), asc(application.id));
    },
    async findSourceByApplyKey(workspaceId, applyKey) {
      const [row] = await tx
        .select({ id: applicationSource.id })
        .from(applicationSource)
        .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.applyKey, applyKey)));
      return row ?? null;
    },
    async hasCareersSource(workspaceId, applicationId) {
      const [row] = await tx
        .select({ id: applicationSource.id })
        .from(applicationSource)
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            eq(applicationSource.applicationId, applicationId),
            // The apply form's own arrivals (careers page, or LinkedIn-tagged: AIV-P3-018), never a source a recruiter
            // recorded as LinkedIn: that must not refuse the candidate, nor tell them the workspace holds them.
            or(eq(applicationSource.source, 'careers_page'), isNotNull(applicationSource.applyKey)),
          ),
        )
        .limit(1);
      return row !== undefined;
    },
    async hasApplicantConsent(workspaceId, applicationId) {
      const [row] = await tx
        .select({ id: applicationSource.id })
        .from(applicationSource)
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            eq(applicationSource.applicationId, applicationId),
            eq(applicationSource.applicantConsented, true),
          ),
        )
        .limit(1);
      return row !== undefined;
    },
    async batchOfApplication(workspaceId, applicationId) {
      const [row] = await tx
        .select({ batchId: applicationSource.batchId })
        .from(applicationSource)
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            eq(applicationSource.applicationId, applicationId),
            isNotNull(applicationSource.batchId),
          ),
        )
        .orderBy(asc(applicationSource.receivedAt), asc(applicationSource.id))
        .limit(1);
      return row?.batchId ?? null;
    },
    // shortcut: compares the link as stored; an apply-form link kept as the candidate typed it is not matched against
    // the standard GitHub form a recruiter adds (evidence still reads it once). Store links in one form if pilots see doubles.
    async hasLink(workspaceId, applicationId, url) {
      const [row] = await tx
        .select({ id: applicationSource.id })
        .from(applicationSource)
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            eq(applicationSource.applicationId, applicationId),
            sql`${url} = any(${applicationSource.links})`,
          ),
        )
        .limit(1);
      return row !== undefined;
    },
    async listAddedLinks(workspaceId, applicationId) {
      const rows = await tx
        .select({
          sourceId: applicationSource.id,
          links: applicationSource.links,
          addedBy: applicationSource.addedBy,
          addedAt: applicationSource.receivedAt,
        })
        .from(applicationSource)
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            eq(applicationSource.applicationId, applicationId),
            isNotNull(applicationSource.addedBy),
          ),
        )
        .orderBy(asc(applicationSource.receivedAt), asc(applicationSource.id));
      return rows.flatMap(({ addedBy, ...row }) => (addedBy ? [{ ...row, addedBy }] : []));
    },
    async findSource(workspaceId, sourceId) {
      const [row] = await tx
        .select({
          personId: application.personId,
          links: applicationSource.links,
          githubLogin: applicationSource.githubLogin,
          fileIds: applicationSource.fileIds,
          batchId: applicationSource.batchId,
          consented: applicationSource.applicantConsented,
          jobId: application.jobId,
          addedBy: applicationSource.addedBy,
        })
        .from(applicationSource)
        .innerJoin(
          application,
          and(
            eq(application.workspaceId, applicationSource.workspaceId),
            eq(application.id, applicationSource.applicationId),
          ),
        )
        .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.id, sourceId)));
      return row ?? null;
    },
    async findApplication(workspaceId, applicationId) {
      const [row] = await tx
        .select()
        .from(application)
        .where(and(eq(application.workspaceId, workspaceId), eq(application.id, applicationId)));
      return row ?? null;
    },
    async findForPersonAndJob(workspaceId, personId, jobId) {
      const [row] = await tx
        .select()
        .from(application)
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            eq(application.personId, personId),
            eq(application.jobId, jobId),
          ),
        );
      return row ?? null;
    },
    async release(workspaceId, applicationId) {
      const released = await tx
        .update(application)
        .set({ held: false })
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            eq(application.id, applicationId),
            eq(application.held, true),
            notInArray(application.stage, ['removed', 'withdrawn']),
          ),
        )
        .returning({ id: application.id });
      return released.length === 1;
    },
    async personHeld(workspaceId, personId) {
      const rows = await tx
        .select({ held: application.held, stage: application.stage })
        .from(application)
        .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
        // Id order, as `applicationsToTriage` updates them, so a move of two of them never deadlocks with this.
        .orderBy(application.id)
        .for('share');
      return rows.some((r) => r.held) && !rows.some((r) => !r.held && live(r.stage));
    },
    async moveStage(workspaceId, applicationId, from, to, by, removal) {
      assertMayMove(to, by);
      // A removal records where the application came from (AIV-P1-465); leaving `removed` clears it. The check
      // constraint refuses a removal without them.
      const removalColumns =
        to === 'removed' && removal && by.kind === 'user'
          ? {
              removedFromStage: from,
              removedBy: by.userId,
              removedAt: removal.at,
              removalReason: removal.reason,
              removalNote: removal.note,
            }
          : from === 'removed'
            ? { removedFromStage: null, removedBy: null, removedAt: null, removalReason: null, removalNote: null }
            : {};
      const moved = await tx
        .update(application)
        .set({ stage: to, ...removalColumns })
        .where(
          and(eq(application.workspaceId, workspaceId), eq(application.id, applicationId), eq(application.stage, from)),
        )
        .returning({ id: application.id });
      return moved.length === 1;
    },
    async listPersonIds(workspaceId, which, jobIds) {
      const rows = await tx
        .selectDistinct({ personId: application.personId })
        .from(application)
        // Inner: a merge moves every source away, so an application left on a merged record says nothing about anyone.
        .innerJoin(
          applicationSource,
          and(
            eq(applicationSource.workspaceId, application.workspaceId),
            eq(applicationSource.applicationId, application.id),
          ),
        )
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            which === 'saved' ? eq(application.stage, 'in_pool') : eq(applicationSource.applicantConsented, true),
            jobIds && anyOf(application.jobId, jobIds),
          ),
        );
      return rows.map((r) => r.personId);
    },
    listAnyJobForPeople(workspaceId, personIds, jobIds) {
      return tx
        .select({
          personId: application.personId,
          jobId: application.jobId,
          stage: application.stage,
          receivedAt: application.receivedAt,
        })
        .from(application)
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            anyOf(application.personId, personIds),
            jobIds && anyOf(application.jobId, jobIds),
          ),
        )
        .orderBy(desc(application.receivedAt), desc(application.id));
    },
    listForJobs(workspaceId, jobIds) {
      // One row per application: DISTINCT ON keeps its earliest source.
      return tx
        .selectDistinctOn([application.receivedAt, application.id], {
          jobId: application.jobId,
          applicationId: application.id,
          personId: application.personId,
          stage: application.stage,
          held: application.held,
          receivedAt: application.receivedAt,
          removedBy: application.removedBy,
          removedAt: application.removedAt,
          removalReason: application.removalReason,
          removalNote: application.removalNote,
          source: applicationSource.source,
          // Any arrival that carried a file: a boolean only, so no file id leaves intake (AIV-P1-317).
          cvReceived: sql<boolean>`exists (select 1 from ${applicationSource} as arrival where arrival.workspace_id = ${application.workspaceId} and arrival.application_id = ${application.id} and cardinality(arrival.file_ids) > 0)`,
        })
        .from(application)
        .innerJoin(
          applicationSource,
          and(
            eq(applicationSource.workspaceId, application.workspaceId),
            eq(applicationSource.applicationId, application.id),
          ),
        )
        .where(and(eq(application.workspaceId, workspaceId), anyOf(application.jobId, jobIds)))
        .orderBy(
          desc(application.receivedAt),
          desc(application.id),
          asc(applicationSource.receivedAt),
          asc(applicationSource.id),
        );
    },

    async deleteAll(workspaceId) {
      // Sources first: they reference both the application and the batch.
      await tx.delete(applicationSource).where(eq(applicationSource.workspaceId, workspaceId));
      await tx.delete(application).where(eq(application.workspaceId, workspaceId));
      await tx.delete(importBatch).where(eq(importBatch.workspaceId, workspaceId));
      await tx.delete(sheetImport).where(eq(sheetImport.workspaceId, workspaceId));
      await tx.delete(uploadLink).where(eq(uploadLink.workspaceId, workspaceId));
      await tx.delete(jobInvitation).where(eq(jobInvitation.workspaceId, workspaceId));
      await tx.delete(channelArrival).where(eq(channelArrival.workspaceId, workspaceId));
      await tx.delete(channelSwitch).where(eq(channelSwitch.workspaceId, workspaceId));
      await tx.delete(outlookConnection).where(eq(outlookConnection.workspaceId, workspaceId));
      await tx.delete(outlookLink).where(eq(outlookLink.workspaceId, workspaceId));
    },
    async listNewForJobs(workspaceId, jobIds) {
      // The inner join drops an application a duplicate merge emptied (AIV-P1-018), as countForJobs does.
      const rows = await tx
        .select({
          jobId: application.jobId,
          applicationId: application.id,
          held: application.held,
          personId: application.personId,
          submittedToClientAt: application.submittedToClientAt,
          source: applicationSource.source,
          receivedAt: applicationSource.receivedAt,
          cvHash: applicationSource.cvHash,
        })
        .from(application)
        .innerJoin(
          applicationSource,
          and(
            eq(applicationSource.workspaceId, application.workspaceId),
            eq(applicationSource.applicationId, application.id),
          ),
        )
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            anyOf(application.jobId, jobIds),
            inArray(application.stage, [...NOT_YET_ASSESSED]),
          ),
        )
        .orderBy(asc(application.id), asc(applicationSource.receivedAt), asc(applicationSource.id));
      const byApplication = new Map<string, Awaited<ReturnType<IntakeStore['listNewForJobs']>>[number]>();
      for (const { source, receivedAt, cvHash, ...app } of rows) {
        const found = byApplication.get(app.applicationId) ?? { ...app, arrivals: [] };
        found.arrivals.push({ source, receivedAt, cvHash });
        byApplication.set(app.applicationId, found);
      }
      return [...byApplication.values()];
    },
    async countForJobs(workspaceId, jobIds) {
      // The inner join drops only an application a duplicate merge emptied (AIV-P1-018), which no longer counts.
      const rows = await tx
        .select({ jobId: application.jobId, total: sql<number>`count(distinct ${application.id})`.mapWith(Number) })
        .from(application)
        .innerJoin(
          applicationSource,
          and(
            eq(applicationSource.workspaceId, application.workspaceId),
            eq(applicationSource.applicationId, application.id),
          ),
        )
        .where(and(eq(application.workspaceId, workspaceId), anyOf(application.jobId, jobIds)))
        .groupBy(application.jobId);
      return new Map(rows.map((row) => [row.jobId, row.total]));
    },
    async countBySource(workspaceId, jobId) {
      const rows = await tx
        .select({
          source: applicationSource.source,
          total: sql<number>`count(distinct ${application.id})`.mapWith(Number),
        })
        .from(application)
        .innerJoin(
          applicationSource,
          and(
            eq(applicationSource.workspaceId, application.workspaceId),
            eq(applicationSource.applicationId, application.id),
          ),
        )
        // A member's added work link is stored as a `recruiter` source: not an arrival, so not counted.
        .where(
          and(
            eq(application.workspaceId, workspaceId),
            eq(application.jobId, jobId),
            ne(applicationSource.source, 'recruiter'),
          ),
        )
        .groupBy(applicationSource.source);
      return Object.fromEntries(rows.map((row) => [row.source, row.total]));
    },
    // shortcut: people are read through the application, so a manual merge after the save counts as merged in it;
    // keep the person each arrival was filed under on the source if recruiters find that confusing.
    async hasBatch(workspaceId, batchId) {
      const found = await tx
        .select({ id: importBatch.id })
        .from(importBatch)
        .where(and(eq(importBatch.workspaceId, workspaceId), eq(importBatch.id, batchId)));
      return found.length > 0;
    },
    async latestBatch(workspaceId, jobId) {
      const [batch] = await tx
        .select({ id: importBatch.id, confirmedBy: importBatch.confirmedBy })
        .from(importBatch)
        .where(
          and(
            eq(importBatch.workspaceId, workspaceId),
            eq(importBatch.jobId, jobId),
            // A channel arrival (AIV-P2-167) is nobody's save.
            ne(importBatch.wordingKey, CHANNEL_WORDING_KEY),
            // The newest CV save: "Add to job" (AIV-P2-156) confirms a batch with no file of its own.
            sql`exists (select 1 from ${applicationSource} s where s.workspace_id = ${importBatch.workspaceId}
              and s.batch_id = ${importBatch.id} and (s.source <> 'recruiter' or cardinality(s.file_ids) > 0))`,
          ),
        )
        .orderBy(desc(importBatch.confirmedAt), desc(importBatch.id))
        .limit(1);
      if (!batch) return null;
      // Every save of that add (saveBatchId). Only a random (v4) id is a dialog's: the server's own ids are ordered by
      // time, so two of them can share a prefix by chance of timing.
      const saves = await tx
        .select({ id: importBatch.id, cvs: importBatch.cvs })
        .from(importBatch)
        .where(
          and(
            eq(importBatch.workspaceId, workspaceId),
            eq(importBatch.jobId, jobId),
            eq(importBatch.confirmedBy, batch.confirmedBy),
            sql`(${importBatch.id} = ${batch.id} or (substr(${batch.id}::text, 15, 1) = '4'
              and left(${importBatch.id}::text, ${sql.raw(String(ADD_ID_PREFIX))}) = left(${batch.id}::text, ${sql.raw(String(ADD_ID_PREFIX))})))`,
          ),
        );
      const people = await tx
        .selectDistinct({ personId: application.personId })
        .from(applicationSource)
        .innerJoin(
          application,
          and(
            eq(application.workspaceId, applicationSource.workspaceId),
            eq(application.id, applicationSource.applicationId),
          ),
        )
        .where(
          and(
            eq(applicationSource.workspaceId, workspaceId),
            inArray(
              applicationSource.batchId,
              saves.map((save) => save.id),
            ),
          ),
        );
      return { cvs: saves.reduce((total, save) => total + save.cvs, 0), personIds: people.map((p) => p.personId) };
    },
  };
}

// An application keeps at least one source, except one a duplicate merge emptied into the survivor's application for
// the same job (AIV-P1-018): kept for the undo, it is no longer an application.
const hasSource = sql`exists (select 1 from ${applicationSource} where ${applicationSource.workspaceId} = ${application.workspaceId} and ${applicationSource.applicationId} = ${application.id})`;

/** The jobs a person applied to, for the worker (AIV-P1-027); the workspace filter here, row-level security below. */
export const jobsForCandidate = async (tx: Tx, workspaceId: string, personId: string) =>
  (
    await tx
      .select({ jobId: application.jobId })
      .from(application)
      .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId), hasSource))
      // Id order, so the assessment worker takes candidate-and-job locks in one order and never deadlocks (AIV-P1-031).
      .orderBy(application.jobId)
  ).map((r) => r.jobId);

/**
 * Every application still in play (not ended, not held), for the worker's re-map (AIV-P1-744), in one order so two
 * workers that sweep together never deadlock.
 */
export const applicationsInPlay = (tx: Tx, workspaceId: string) =>
  tx
    .select({ candidateId: application.personId, jobId: application.jobId })
    .from(application)
    .where(
      and(
        eq(application.workspaceId, workspaceId),
        notInArray(
          application.stage,
          STAGES.filter((s) => !withdrawable(s)),
        ),
        eq(application.held, false),
        hasSource,
      ),
    )
    .orderBy(application.jobId, application.personId);

/** An application's person, job and stage, or null for none or one a duplicate merge emptied (AIV-P2-001's interviews). */
export const findApplication = async (tx: Tx, workspaceId: string, applicationId: string) => {
  const [row] = await tx
    .select({ personId: application.personId, jobId: application.jobId, stage: application.stage })
    .from(application)
    .where(and(eq(application.workspaceId, workspaceId), eq(application.id, applicationId), hasSource));
  return row ?? null;
};

/**
 * Every application ever made to a job and its person, for the job's audit trail (AIV-P2-133): one a duplicate merge
 * emptied too, since its stage changes stay in the log.
 */
export const applicationPeople = (tx: Tx, workspaceId: string, jobId: string) =>
  tx
    .select({ applicationId: application.id, personId: application.personId })
    .from(application)
    .where(and(eq(application.workspaceId, workspaceId), eq(application.jobId, jobId)));

/** The ids of the files on the arrivals of the applications to these jobs (ADR-029 point 11); not authorised itself. */
export const filesOnJobs = async (tx: Tx, workspaceId: string, jobIds: readonly string[]): Promise<string[]> => {
  if (jobIds.length === 0) return [];
  const rows = await tx
    .select({ fileIds: applicationSource.fileIds })
    .from(applicationSource)
    .innerJoin(
      application,
      and(
        eq(application.workspaceId, applicationSource.workspaceId),
        eq(application.id, applicationSource.applicationId),
      ),
    )
    .where(and(eq(applicationSource.workspaceId, workspaceId), anyOf(application.jobId, jobIds)));
  return [...new Set(rows.flatMap((r) => r.fileIds))];
};

/**
 * Every application of each person who is on one of `jobIds`, as (person, job) pairs: the caller's own jobs and any
 * other. For `createPeopleInReach`, which runs it as the workspace.
 */
export const applicationsOfPeopleOn = (tx: Tx, workspaceId: string, jobIds: readonly string[]) =>
  tx
    .select({ personId: application.personId, jobId: application.jobId, receivedAt: application.receivedAt })
    .from(application)
    .where(
      and(
        eq(application.workspaceId, workspaceId),
        inArray(
          application.personId,
          tx
            .select({ personId: application.personId })
            .from(application)
            .where(and(eq(application.workspaceId, workspaceId), anyOf(application.jobId, jobIds))),
        ),
      ),
    );

/** `candidatesForJob` for several jobs in one read, by job id; a job with none is absent (AIV-P1-574). */
export const candidatesForJobs = async (tx: Tx, workspaceId: string, jobIds: readonly string[]) => {
  const rows = await tx
    .select({ jobId: application.jobId, personId: application.personId })
    .from(application)
    .where(and(eq(application.workspaceId, workspaceId), anyOf(application.jobId, jobIds), hasSource));
  const byJob = new Map<string, Set<string>>();
  for (const { jobId, personId } of rows) byJob.set(jobId, (byJob.get(jobId) ?? new Set()).add(personId));
  return byJob;
};

/** The stage of each of these applications, by application id, as `findApplication` finds them, in one read (AIV-P1-574). */
export const applicationStages = async (tx: Tx, workspaceId: string, applicationIds: readonly string[]) =>
  new Map(
    (
      await tx
        .select({ id: application.id, stage: application.stage })
        .from(application)
        .where(and(eq(application.workspaceId, workspaceId), anyOf(application.id, applicationIds), hasSource))
    ).map((a) => [a.id, a.stage]),
  );

/** Whether the person's application to the job was already submitted to a client, for the first pass (AIV-P1-020). */
export const submittedToClient = async (tx: Tx, workspaceId: string, personId: string, jobId: string) =>
  (
    await tx
      .select({ id: application.id })
      .from(application)
      .where(
        and(
          eq(application.workspaceId, workspaceId),
          eq(application.personId, personId),
          eq(application.jobId, jobId),
          isNotNull(application.submittedToClientAt),
        ),
      )
  ).length > 0;

/** Still on the job: neither removed from it nor withdrawn. */
const live = (stage: Stage) => stage !== 'removed' && stage !== 'withdrawn';

/** What a duplicate merge moved for one person (AIV-P1-018), stored with the merge and read back for its undo. */
const movedSchema = z.strictObject({
  /** Applications now the survivor's. */
  applicationIds: z.array(z.uuid()),
  /** The sources those applications held when they moved; absent on merges stored before it, whose undo moves them whole. */
  applicationSourceIds: z.array(z.uuid()).optional(),
  /** Survivor applications this merge released (AIV-P2-160), held again by its undo; absent on older merges. */
  releasedIds: z.array(z.uuid()).default([]),
  /** Sources moved into the survivor's application for a job both applied to, each with the application it left. */
  sources: z.array(z.strictObject({ id: z.uuid(), from: z.uuid() })),
});

/**
 * A person's applications for a duplicate merge (AIV-P1-018), in the merge's transaction: listed for its preview, moved
 * to the survivor, and moved back by its undo. When both applied to the same job (one application per person and job),
 * the merged person's sources join the survivor's application and their emptied application is kept for the undo.
 */
export const applicationRecords = {
  async list(tx: Tx, workspaceId: string, personId: string) {
    const rows = await tx
      .select({
        applicationId: application.id,
        jobId: application.jobId,
        stage: application.stage,
        source: applicationSource.source,
        fileIds: applicationSource.fileIds,
        receivedAt: applicationSource.receivedAt,
      })
      .from(application)
      .innerJoin(
        applicationSource,
        and(
          eq(applicationSource.workspaceId, application.workspaceId),
          eq(applicationSource.applicationId, application.id),
        ),
      )
      .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
      .orderBy(asc(application.receivedAt), asc(application.id), asc(applicationSource.receivedAt));
    const byApplication = new Map<
      string,
      { jobId: string; stage: Stage; sources: Source[]; files: { fileId: string; receivedAt: Date }[] }
    >();
    for (const r of rows) {
      const entry = byApplication.get(r.applicationId) ?? { jobId: r.jobId, stage: r.stage, sources: [], files: [] };
      if (!entry.sources.includes(r.source)) entry.sources.push(r.source);
      // The files each arrival carried, so the merge preview can show and open each record's CV (AIV-P1-475).
      entry.files.push(...r.fileIds.map((fileId) => ({ fileId, receivedAt: r.receivedAt })));
      byApplication.set(r.applicationId, entry);
    }
    return [...byApplication.values()];
  },

  async move(tx: Tx, workspaceId: string, fromId: string, toId: string) {
    const ofPerson = (personId: string) =>
      tx
        .select({ id: application.id, jobId: application.jobId, held: application.held, stage: application.stage })
        .from(application)
        .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
        .orderBy(asc(application.id))
        .for('update');
    const targets = await ofPerson(toId);
    const survivors = new Map(targets.map((a) => [a.jobId, a.id]));
    let anyHeld = targets.some((a) => a.held);
    const moved: z.infer<typeof movedSchema> & { applicationSourceIds: string[] } = {
      applicationIds: [],
      applicationSourceIds: [],
      releasedIds: [],
      sources: [],
    };
    for (const app of await ofPerson(fromId)) {
      anyHeld ||= app.held;
      const into = survivors.get(app.jobId);
      if (!into) {
        await tx
          .update(application)
          .set({ personId: toId })
          .where(and(eq(application.workspaceId, workspaceId), eq(application.id, app.id)));
        moved.applicationIds.push(app.id);
        const held = await tx
          .select({ id: applicationSource.id })
          .from(applicationSource)
          .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.applicationId, app.id)));
        moved.applicationSourceIds.push(...held.map((s) => s.id));
        continue;
      }
      const sources = await tx
        .update(applicationSource)
        .set({ applicationId: into })
        .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.applicationId, app.id)))
        .returning({ id: applicationSource.id });
      moved.sources.push(...sources.map((s) => ({ id: s.id, from: app.id })));
      // Already assessed on the merged side stays assessed (AIV-P2-160); one removed or withdrawn releases nobody.
      // SAFETY: mutation check: dropped this release -> held-applications.test.ts "duplicate merge" failed
      if (!app.held && live(app.stage) && (await intakeStore(tx).release(workspaceId, into)))
        moved.releasedIds.push(into);
    }
    // A survivor no longer held may have links kept from before, on either record, which no later release would reach:
    // the event queues them (and maps that job), once the merge has committed.
    // SAFETY: mutation check: dropped this enqueue -> held-applications.test.ts "duplicate merge" failed
    if (anyHeld && !(await intakeStore(tx).personHeld(workspaceId, toId))) {
      const released = (await ofPerson(toId)).find((a) => !a.held && live(a.stage));
      if (released)
        await enqueue(tx, outbox, ApplicationReleasedV1, {
          workspaceId,
          payload: { applicationId: released.id, candidateId: toId, jobId: released.jobId },
          dedupeKey: `release:${released.id}:${uuidv7()}`,
          occurredAt: new Date(),
        });
    }
    return { moved, count: moved.applicationIds.length + new Set(moved.sources.map((s) => s.from)).size };
  },

  /**
   * Moves back exactly what `move` moved. A source that arrived on a moved application after the merge, by either
   * person's identifiers, was filed under the survivor, so it stays theirs: it goes to the survivor's application for
   * that job, made as a new arrival's would be (stage `new`).
   */
  // shortcut: an arrival after the merge by the merged person's own identifiers also stays with the survivor on undo;
  // record the person each arrival matched and split here when recruiters see it (AIV-P1-018 follow-up).
  async restore(tx: Tx, workspaceId: string, fromId: string, toId: string, stored: unknown) {
    const moved = movedSchema.parse(stored);
    const back =
      moved.applicationIds.length === 0
        ? []
        : await tx
            .update(application)
            .set({ personId: fromId })
            .where(
              and(
                eq(application.workspaceId, workspaceId),
                eq(application.personId, toId),
                inArray(application.id, moved.applicationIds),
              ),
            )
            .returning({ id: application.id, jobId: application.jobId, held: application.held });
    const later =
      back.length === 0 || !moved.applicationSourceIds
        ? []
        : await tx
            .select({
              id: applicationSource.id,
              applicationId: applicationSource.applicationId,
              receivedAt: applicationSource.receivedAt,
            })
            .from(applicationSource)
            .where(
              and(
                eq(applicationSource.workspaceId, workspaceId),
                inArray(
                  applicationSource.applicationId,
                  back.map((a) => a.id),
                ),
                notInArray(applicationSource.id, moved.applicationSourceIds),
              ),
            )
            .orderBy(asc(applicationSource.receivedAt), asc(applicationSource.id));
    for (const source of later) {
      const from = back.find((a) => a.id === source.applicationId);
      if (!from) continue;
      const { jobId, held } = from;
      const theirs = await intakeStore(tx).insertOrGetApplication({
        id: uuidv7(),
        workspaceId,
        personId: toId,
        jobId,
        stage: 'new',
        receivedAt: source.receivedAt,
        submittedToClientAt: null,
        held,
      });
      await tx
        .update(applicationSource)
        .set({ applicationId: theirs.id })
        .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.id, source.id)));
    }
    for (const { id, from } of moved.sources)
      await tx
        .update(applicationSource)
        .set({ applicationId: from })
        .where(and(eq(applicationSource.workspaceId, workspaceId), eq(applicationSource.id, id)));
    // Held again as before the merge (AIV-P2-160), so the reassessment its undo starts does no full work for them.
    // shortcut: also when a person assessed them since; keep the flag if pilots undo merges after assessing.
    if (moved.releasedIds.length > 0)
      await tx
        .update(application)
        .set({ held: true })
        .where(and(eq(application.workspaceId, workspaceId), inArray(application.id, moved.releasedIds)));
  },
};

/** The member's link with this hash, unused and unexpired at `at`. */
const openLink = (workspaceId: string, { userId, tokenHash, at }: { userId: string; tokenHash: string; at: Date }) =>
  and(
    eq(uploadLink.workspaceId, workspaceId),
    eq(uploadLink.tokenHash, tokenHash),
    eq(uploadLink.userId, userId),
    isNull(uploadLink.usedAt),
    gt(uploadLink.expiresAt, at),
  );

/** CV upload links (AIV-P1-231) over a workspace-scoped transaction; filtered by workspace, with RLS the second layer. */
export function uploadLinkStore(tx: Tx): UploadLinkStore {
  return {
    async insert(link) {
      await tx.insert(uploadLink).values(link);
    },
    async findOpen(workspaceId, match) {
      // Over every job (AIV-P1-410): the use case checks the member still works on the link's job, and refuses.
      const [row] = await inWholeWorkspace(tx, () =>
        tx.select({ jobId: uploadLink.jobId }).from(uploadLink).where(openLink(workspaceId, match)),
      );
      return row?.jobId ?? null;
    },
    async use(workspaceId, match) {
      // One statement: of two concurrent confirms, the second waits on the row lock, then finds it used.
      // SAFETY: mutation check: used without inWholeWorkspace -> group-people.test.ts "upload link" failed
      const [row] = await inWholeWorkspace(tx, () =>
        tx
          .update(uploadLink)
          .set({ usedAt: match.at })
          .where(openLink(workspaceId, match))
          .returning({ jobId: uploadLink.jobId }),
      );
      return row?.jobId ?? null;
    },
  };
}

/** Sheet imports (AIV-P1-103) over a workspace-scoped transaction; filtered by workspace, with RLS the second layer. */
export function sheetStore(tx: Tx): SheetStore {
  return {
    async insert(values) {
      await tx.insert(sheetImport).values(values);
    },
    async find(workspaceId, id) {
      const [row] = await tx
        .select()
        .from(sheetImport)
        .where(and(eq(sheetImport.workspaceId, workspaceId), eq(sheetImport.id, id)));
      return row ?? null;
    },
    async move(workspaceId, id, from, change) {
      const moved = await tx
        .update(sheetImport)
        .set(change)
        .where(and(eq(sheetImport.workspaceId, workspaceId), eq(sheetImport.id, id), eq(sheetImport.status, from)))
        .returning({ id: sheetImport.id });
      return moved.length > 0;
    },
  };
}

/**
 * The jobs whose evidence is worked on (AIV-P2-160): `jobsForCandidate` without held applications, for the worker's
 * fan-outs, so nobody held is mapped, scored or re-read. Closed jobs are in it: what a read looks for, and the one-off
 * re-read, still need them. The mapping and scoring fan-outs leave them out themselves (`jobOpen`, AIV-P1-747).
 */
// SAFETY: mutation check: dropped `eq(application.held, false)` here -> held-applications.test.ts "arrives by" failed
export const releasedJobsForCandidate = async (tx: Tx, workspaceId: string, personId: string) =>
  (
    await tx
      .select({ jobId: application.jobId })
      .from(application)
      .where(
        and(
          eq(application.workspaceId, workspaceId),
          eq(application.personId, personId),
          eq(application.held, false),
          hasSource,
        ),
      )
      .orderBy(application.jobId)
  ).map((r) => r.jobId);

/** The people who applied to a job, held applications aside (AIV-P2-160), for the worker, in id order as above. */
// SAFETY: mutation check: dropped `eq(application.held, false)` here -> held-applications.test.ts "guide approved" failed
export const releasedCandidatesForJob = async (tx: Tx, workspaceId: string, jobId: string) =>
  (
    await tx
      .select({ personId: application.personId })
      .from(application)
      .where(
        and(
          eq(application.workspaceId, workspaceId),
          eq(application.jobId, jobId),
          eq(application.held, false),
          hasSource,
        ),
      )
      .orderBy(application.personId)
  ).map((r) => r.personId);

export const invitationStore = (tx: Tx): InvitationStore => ({
  async replaceOpen(workspaceId, personId, jobId, at) {
    await tx
      .update(jobInvitation)
      .set({ answer: 'replaced', answeredAt: at })
      .where(
        and(
          eq(jobInvitation.workspaceId, workspaceId),
          eq(jobInvitation.personId, personId),
          eq(jobInvitation.jobId, jobId),
          isNull(jobInvitation.answer),
        ),
      );
  },
  async insert(row) {
    const inserted = await tx.insert(jobInvitation).values(row).onConflictDoNothing().returning();
    return inserted.length > 0;
  },
  async hasOpen(workspaceId, personId, jobId, at) {
    const [found] = await tx
      .select({ id: jobInvitation.id })
      .from(jobInvitation)
      .where(
        and(
          eq(jobInvitation.workspaceId, workspaceId),
          eq(jobInvitation.personId, personId),
          eq(jobInvitation.jobId, jobId),
          isNull(jobInvitation.answer),
          gt(jobInvitation.expiresAt, at),
        ),
      );
    return !!found;
  },
  async findByHash(workspaceId, tokenHash, lock) {
    const query = tx
      .select()
      .from(jobInvitation)
      .where(and(eq(jobInvitation.workspaceId, workspaceId), eq(jobInvitation.tokenHash, tokenHash)));
    const [found] = await (lock ? query.for('update') : query);
    return found ?? null;
  },
  async answer(workspaceId, id, answer, at) {
    await tx
      .update(jobInvitation)
      .set({ answer, answeredAt: at })
      .where(and(eq(jobInvitation.workspaceId, workspaceId), eq(jobInvitation.id, id), isNull(jobInvitation.answer)));
  },
});

type FactsRow = typeof practicalFacts.$inferSelect;

/** A stored row as the domain reads it; the salary's keys in `salarySchema` order, for `changedFactFields`. */
const factsOf = (r: FactsRow): StoredPracticalFacts => ({
  applicationId: r.applicationId,
  salary:
    r.salaryMinMinor === null || r.salaryMaxMinor === null || r.salaryCurrency === null
      ? null
      : { minMinor: r.salaryMinMinor, maxMinor: r.salaryMaxMinor, currency: r.salaryCurrency as 'AED' | 'SAR' },
  negotiable: r.salaryNegotiable,
  noticeDays: r.noticeDays,
  rightToWork: r.rightToWork as StoredPracticalFacts['rightToWork'],
  location: r.location,
  canWorkFromJobLocation: r.canWorkFromJobLocation,
  shifts: r.shifts as StoredPracticalFacts['shifts'],
  sources: r.sources,
});

/** Practical facts over a workspace-scoped transaction: the workspace filter here, row-level security below (ADR-005). */
export function practicalFactsStore(tx: Tx): PracticalFactsStore {
  return {
    async find(workspaceId, applicationId) {
      const [row] = await tx
        .select()
        .from(practicalFacts)
        .where(and(eq(practicalFacts.workspaceId, workspaceId), eq(practicalFacts.applicationId, applicationId)));
      return row ? factsOf(row) : null;
    },
    async listForJob(workspaceId, jobId) {
      const rows = await tx
        .select({ facts: practicalFacts })
        .from(practicalFacts)
        .innerJoin(
          application,
          and(
            eq(application.workspaceId, practicalFacts.workspaceId),
            eq(application.id, practicalFacts.applicationId),
          ),
        )
        .where(and(eq(practicalFacts.workspaceId, workspaceId), eq(application.jobId, jobId), hasSource))
        .orderBy(practicalFacts.applicationId);
      return rows.map((r) => factsOf(r.facts));
    },
    async save(workspaceId, facts) {
      const values = {
        salaryMinMinor: facts.salary?.minMinor ?? null,
        salaryMaxMinor: facts.salary?.maxMinor ?? null,
        salaryCurrency: facts.salary?.currency ?? null,
        salaryNegotiable: facts.negotiable,
        noticeDays: facts.noticeDays,
        rightToWork: facts.rightToWork,
        location: facts.location,
        canWorkFromJobLocation: facts.canWorkFromJobLocation,
        shifts: facts.shifts,
        sources: facts.sources,
      };
      await tx
        .insert(practicalFacts)
        .values({ workspaceId, applicationId: facts.applicationId, ...values })
        .onConflictDoUpdate({ target: [practicalFacts.workspaceId, practicalFacts.applicationId], set: values });
    },
  };
}
