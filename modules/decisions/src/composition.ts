// Builds the decisions module for an app (ADR-002: only apps and test suites import this).
import {
  AiUnavailable,
  BudgetExceeded,
  ContentFiltered,
  InvalidCitation,
  MissingIdentifiers,
  SchemaMismatch,
  SourceTooLong,
  summariseMemberRequest,
  UncitedOutput,
  type AiClient,
} from '@credalent/ai';
import type { AssessmentContract } from '@credalent/assessment';
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { Handler, Scheduler } from '@credalent/db/consumer';
import { enqueue, newEnvelope } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import type { JobsContract } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { WorkspacesContract } from '@credalent/workspaces';
import { packUseCases, type Ports } from './application/packs.ts';
import { clientShareUseCases, remindDue, shareUseCases, type ReminderPorts } from './application/shares.ts';
import { workspacePacksUseCases } from './application/workspacePacks.ts';
import { summarisePack, type SummaryPorts } from './application/summaries.ts';
import { overriddenByMonth } from './domain/override.ts';
import {
  DecisionChangedV1,
  DecisionsRecordedV1,
  HireCompletedV1,
  PackMembersAddedV1,
  PackReadyV1,
  type ClientShares,
  type DecisionsContract,
  type OverrideReads,
} from './contracts/index.ts';
import { packStore, shareStore } from './infrastructure/repository.ts';
import { hashToken, newToken } from './infrastructure/token.ts';
import { listWorkspacePacks } from './infrastructure/workspacePacks.ts';
import { decision, inbox, outbox, pack as packTable, packMember, packShare } from './infrastructure/schema.ts';

export { decisionsErasure as personErasure } from './infrastructure/erasure.ts';

// shortcut: the pack summaries share the `assessment` queue, which every environment already has and consumes, so the
// pilot needs no infrastructure change (as the meeting-summary analysis does); give decisions its own queue
// (infra/modules/messaging.bicep) with the first consumer of DecisionsRecorded.v1.
export const PACK_SUMMARY_QUEUE = 'assessment';

/**
 * The store with a hire and a pack's place read as the person's who holds them now: both keep the id they were recorded
 * with, so a merge never rewrites a decision (AIV-P1-799). Every list of who is hired or in a pack goes through these two.
 */
// SAFETY: mutation check: returned packStore(tx) alone -> person-status.test.ts "once her record is merged" failed.
function followingMerges(
  tx: Tx,
  survivors: NonNullable<Parameters<typeof createDecisions>[5]>,
): ReturnType<typeof packStore> {
  const store = packStore(tx);
  return {
    ...store,
    async listHired(workspaceId) {
      const hired = await store.listHired(workspaceId);
      const now = await survivors(
        tx,
        workspaceId,
        hired.map((h) => h.candidateId),
      );
      return hired.map((h) => ({ ...h, candidateId: now.get(h.candidateId) ?? h.candidateId }));
    },
    async listForJobs(workspaceId, jobIds) {
      const packs = await store.listForJobs(workspaceId, jobIds);
      const now = await survivors(
        tx,
        workspaceId,
        packs.flatMap((p) => p.candidateIds),
      );
      return packs.map((p) => ({ ...p, candidateIds: [...new Set(p.candidateIds.map((id) => now.get(id) ?? id))] }));
    },
  };
}

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createDecisions(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace' | 'getSettings'>,
  jobs: Pick<JobsContract, 'getJob' | 'jobsFor' | 'holdOpen'>,
  assessment: Pick<AssessmentContract, 'listRanking' | 'getLatestAssessment'>,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
  /** The candidates composition's `survivorsAsSystem` (AIV-P1-799); without it nobody was merged. */
  survivors?: (tx: Tx, workspaceId: string, personIds: readonly string[]) => Promise<ReadonlyMap<string, string>>,
): DecisionsContract {
  const ports: Ports = {
    storeFor: (tx) => (survivors ? followingMerges(tx, survivors) : packStore(tx)),
    publishPackReady: (tx, pack) =>
      enqueue(tx, outbox, PackReadyV1, {
        workspaceId: pack.workspaceId,
        payload: { packId: pack.id, jobId: pack.jobId },
        dedupeKey: `pack-ready:${pack.id}`,
        occurredAt: pack.preparedAt,
      }),
    publishMembersAdded: (tx, pack, position, at) =>
      enqueue(tx, outbox, PackMembersAddedV1, {
        workspaceId: pack.workspaceId,
        payload: { packId: pack.id, jobId: pack.jobId },
        // A pack's positions only grow, so each add has its own first position.
        dedupeKey: `pack-members-added:${pack.id}:${position}`,
        occurredAt: at,
      }),
    publishDecisionsRecorded: (tx, pack, at) =>
      enqueue(tx, outbox, DecisionsRecordedV1, {
        workspaceId: pack.workspaceId,
        payload: { packId: pack.id, jobId: pack.jobId },
        dedupeKey: `decisions-recorded:${pack.id}`,
        occurredAt: at,
      }),
    publishDecisionChanged: (tx, pack, candidateId, at) =>
      enqueue(tx, outbox, DecisionChangedV1, {
        workspaceId: pack.workspaceId,
        payload: { packId: pack.id, jobId: pack.jobId, candidateId },
        dedupeKey: `decision-changed:${pack.id}:${candidateId}`,
        occurredAt: at,
      }),
    publishHireCompleted: (tx, hire) =>
      enqueue(tx, outbox, HireCompletedV1, {
        workspaceId: hire.workspaceId,
        payload: { jobId: hire.jobId, candidateId: hire.candidateId },
        dedupeKey: `hire-completed:${hire.jobId}:${hire.candidateId}`,
        occurredAt: hire.recordedAt,
      }),
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
    job: async (ctx, jobId) => {
      const job = await jobs.getJob(ctx, jobId);
      return (
        job && { jobId: job.id, clientId: job.clientId, hiringOwnerUserId: job.hiringOwnerUserId, stage: job.stage }
      );
    },
    jobsFor: (ctx, action, jobIds) => jobs.jobsFor(ctx, action, jobIds),
    ranking: async (ctx, jobId) => {
      const ranking = await assessment.listRanking(ctx, jobId);
      return ranking.status === 'ranked'
        ? { rubricVersionId: ranking.rubricVersionId, candidateIds: ranking.rows.map((r) => r.candidateId) }
        : null;
    },
    latestAssessment: (ctx, candidateId, jobId) => assessment.getLatestAssessment(ctx, candidateId, jobId),
    auditDecision: (ctx, jobId, d, previous) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: d.decidedBy } },
        {
          action: 'decision.recorded',
          subject: { type: 'candidate', id: d.candidateId },
          note: d.note,
          ...(previous && { before: { decision: previous } }),
          after: { packId: d.packId, jobId, decision: d.decision },
        },
      ),
    auditHire: (ctx, h) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: h.recordedBy } },
        {
          action: 'hire.recorded',
          subject: { type: 'candidate', id: h.candidateId },
          note: h.note,
          after: { packId: h.packId, jobId: h.jobId },
        },
      ),
    auditPackCreated: (ctx, pack, reason) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'pack.created',
          subject: { type: 'pack', id: pack.id },
          note: reason,
          after: { jobId: pack.jobId, rubricVersionId: pack.rubricVersionId },
        },
      ),
    auditMemberAdded: (ctx, jobId, m, reason) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'pack.member_added',
          subject: { type: 'candidate', id: m.candidateId },
          note: reason,
          after: { packId: m.packId, jobId, assessmentId: m.assessmentId, position: m.position },
        },
      ),
    auditNoteUpdated: (ctx, pack) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        { action: 'pack.note.updated', subject: { type: 'pack', id: pack.id }, after: { jobId: pack.jobId } },
      ),
    auditFactsUpdated: (ctx, pack, candidateId, fields) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'pack.member.facts.updated',
          subject: { type: 'candidate', id: candidateId },
          // The changed fields' names only: their values are candidate personal data (AGENTS.md 1.2).
          after: { packId: pack.id, jobId: pack.jobId, fields: fields.join(',') },
        },
      ),
    newId: () => uuidv7(),
    now,
  };
  return {
    ...packUseCases(ports),
    ...workspacePacksUseCases({ ...ports, listWorkspacePacks }),
    ...shareUseCases({
      ...ports,
      shareStoreFor: shareStore,
      shareDays: async (ctx) => (await workspaces.getSettings(ctx)).clientShareLinkDays,
      newToken,
      holdOpen: (ctx, jobId) => jobs.holdOpen(ctx, jobId),
      auditShared: (ctx, pack, share, reason) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'pack.shared',
            subject: { type: 'pack', id: pack.id },
            // The person's reason (AIV-P1-517); with whom is the client's name, their address stays on the share.
            note: reason,
            after: {
              client: share.clientName,
              jobId: pack.jobId,
              shareId: share.id,
              expiresAt: share.expiresAt.toISOString(),
              // Whom the recruiter recommended to the client (AIV-P1-471), opaque ids, comma-separated (values are scalars).
              recommended: (share.view.recommended ?? []).join(','),
            },
          },
        ),
      auditReissued: (ctx, pack, share, reason) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'pack.link_reissued',
            subject: { type: 'pack', id: pack.id },
            note: reason,
            after: { jobId: pack.jobId, shareId: share.id },
          },
        ),
      auditRevoked: (ctx, pack, share) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'pack.share_revoked',
            subject: { type: 'pack', id: pack.id },
            after: { jobId: pack.jobId, shareId: share.id },
          },
        ),
      auditUndone: (ctx, pack, share) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'pack.share_undone',
            subject: { type: 'pack', id: pack.id },
            after: { jobId: pack.jobId, shareId: share.id },
          },
        ),
      auditResultsEmailed: (ctx, pack, { name, sendId, messageId }) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'pack.results_emailed',
            subject: { type: 'pack', id: pack.id },
            // To whom: their name; the address stays sealed on the email (audit values hold no contact detail).
            note: name,
            after: { jobId: pack.jobId, sendId, messageId },
          },
        ),
      auditExported: (ctx, pack, format) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          { action: 'pack.exported', subject: { type: 'pack', id: pack.id }, after: { jobId: pack.jobId, format } },
        ),
    }),
  };
}

/**
 * The worker's shortlist reminder sweep (AIV-P1-268): every active workspace in its own transaction under its RLS, each
 * link past its answer-by day with no answer reminded once through `reminders` (the notifications composition's
 * `createReminderQueue`), marked and audited `pack.share_reminded` (system actor) last. Idempotent. Counts only.
 */
export function createPackReminderSweep(config: {
  db: Db;
  audit: Pick<AuditContract, 'record'>;
  /** The notifications composition's `createReminderQueue`, as the worker wires it. */
  reminders: {
    queueReminder(
      ctx: { tx: Tx; workspaceId: string },
      input: { causedBy: string; last: boolean; template: 'pack-shared' },
    ): Promise<{ messageId: string } | null>;
  };
  /** The active workspaces' opaque ids: a suspended workspace's links read as revoked, so nobody is chased. */
  workspaceIds(): Promise<string[]>;
  timeZone: ReminderPorts['timeZone'];
  now?: () => Date;
}): () => Promise<{ workspaces: number; reminded: number }> {
  const ports: ReminderPorts = {
    shareStoreFor: shareStore,
    waits: shareWaitsAsSystem,
    queueReminder: async (tx, workspaceId, shareId) =>
      (await config.reminders.queueReminder(
        { tx, workspaceId },
        { causedBy: shareId, last: false, template: 'pack-shared' },
      )) !== null,
    auditReminded: async (tx, share) =>
      config.audit.record(
        { tx, workspaceId: share.workspaceId, actor: { type: 'system' } },
        {
          action: 'pack.share_reminded',
          subject: { type: 'pack', id: share.packId },
          after: {
            jobId: (await packStore(tx).findPack(share.workspaceId, share.packId))?.jobId ?? null,
            shareId: share.id,
          },
        },
      ),
    timeZone: config.timeZone,
    now: config.now ?? (() => new Date()),
  };
  return async () => {
    const ids = await config.workspaceIds();
    let reminded = 0;
    for (const workspaceId of ids)
      try {
        reminded += await withWorkspace(config.db, workspaceId, (tx) => remindDue(ports, tx, workspaceId));
      } catch (error) {
        // One workspace's failure (rolled back) never stops the others' reminders; the next pass tries it again.
        log.error(
          { area: 'decisions', workspaceId, 'error.type': error instanceof Error ? error.name : 'unknown' },
          'shortlist reminder sweep failed for a workspace',
        );
      }
    return { workspaces: ids.length, reminded };
  };
}

/**
 * The client shortlist page's link (AIV-P2-013): no session; the token is the only credential. `workspaceActive` is the
 * workspaces composition's `workspaceActiveAsSystem`.
 */
export function createClientShares(config: {
  db: Db;
  audit: Pick<AuditContract, 'record'>;
  workspaceActive: (tx: Tx, workspaceId: string) => Promise<boolean>;
  now?: () => Date;
}): ClientShares {
  const { db, audit } = config;
  const now = config.now ?? (() => new Date());
  return clientShareUseCases({
    hash: hashToken,
    findToken: (hash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (pack_share_public_read).
        await tx.execute(sql`select set_config('app.pack_share_token_hash', ${hash}, true)`);
        const [found] = await tx
          .select({ workspaceId: packShare.workspaceId, id: packShare.id })
          .from(packShare)
          .where(eq(packShare.tokenHash, hash));
        return found ?? null;
      }),
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
    workspaceActive: config.workspaceActive,
    shareStoreFor: shareStore,
    auditOpened: (tx, share) =>
      audit.record(
        { tx, workspaceId: share.workspaceId, actor: { type: 'client', id: share.id } },
        { action: 'pack.share_opened', subject: { type: 'pack', id: share.packId }, after: { shareId: share.id } },
      ),
    packOf: async (tx, workspaceId, packId) => {
      const pack = await packStore(tx).findPack(workspaceId, packId);
      return pack && { jobId: pack.jobId, status: pack.status };
    },
    auditResponded: (tx, share, count) =>
      audit.record(
        { tx, workspaceId: share.workspaceId, actor: { type: 'client', id: share.id } },
        {
          action: 'pack.client_responded',
          subject: { type: 'pack', id: share.packId },
          after: { shareId: share.id, count },
        },
      ),
    now,
  });
}

/**
 * The operator console's "Ranking overridden" (AIV-P5-024, ADR-012 point 6), for `/ops` only: each call runs inside
 * `withWorkspace(workspaceId)` and returns counts per month, never a pack, candidate or score. The console checks its
 * operator policy first. Reads the packs with a decision recorded at or after `since`; an earlier month among them is
 * then incomplete, so ask for whole months and read no month before `since`.
 */
export function createOverrideReads(db: Db): OverrideReads {
  return {
    overridesFor: (workspaceId, since) =>
      withWorkspace(db, workspaceId, async (tx) => {
        const recent = tx
          .select({ packId: decision.packId })
          .from(decision)
          .where(and(eq(decision.workspaceId, workspaceId), gte(decision.decidedAt, since)));
        const rows = await tx
          .select({
            packId: decision.packId,
            decision: decision.decision,
            backedScore: packMember.backedScore,
            upperBound: packMember.upperBound,
            decidedAt: decision.decidedAt,
          })
          .from(decision)
          .innerJoin(
            packMember,
            and(
              eq(packMember.workspaceId, decision.workspaceId),
              eq(packMember.packId, decision.packId),
              eq(packMember.candidateId, decision.candidateId),
            ),
          )
          .where(and(eq(decision.workspaceId, workspaceId), inArray(decision.packId, recent)));
        return overriddenByMonth(rows);
      }),
    packsDecidedSince: (workspaceId, since) =>
      withWorkspace(db, workspaceId, async (tx) => {
        const [packs] = await tx
          .select({ n: sql<number>`count(distinct ${decision.packId})::int` })
          .from(decision)
          .where(and(eq(decision.workspaceId, workspaceId), gte(decision.decidedAt, since)));
        return packs?.n ?? 0;
      }),
  };
}

/**
 * A pack's recorded decisions as the system reads them, in a worker job's workspace-scoped transaction with no member:
 * intake's `DecisionsRecorded.v1` handler (AIV-P2-012), wired by the worker. Not authorised itself.
 */
export const readDecisionsAsSystem = (tx: Tx, workspaceId: string, packId: string) =>
  packStore(tx).listDecisions(workspaceId, packId);

/**
 * The latest decision recorded on a candidate for a job, across the job's packs, or null, as the system reads it: the
 * worker's send-time check of a scheduled decision email (AIV-P2-075). `hire` once they are hired, so no email still
 * tells them they go to the next round (AIV-P1-785). Not authorised itself.
 */
export const latestDecisionAsSystem = async (tx: Tx, workspaceId: string, candidateId: string, jobId: string) => {
  const hired = await packStore(tx).listHired(workspaceId);
  if (hired.some((h) => h.candidateId === candidateId && h.jobId === jobId)) return 'hire';
  const [latest] = await tx
    .select({ decision: decision.decision })
    .from(decision)
    .innerJoin(packTable, and(eq(packTable.workspaceId, decision.workspaceId), eq(packTable.id, decision.packId)))
    .where(
      and(eq(decision.workspaceId, workspaceId), eq(decision.candidateId, candidateId), eq(packTable.jobId, jobId)),
    )
    .orderBy(desc(decision.decidedAt))
    .limit(1);
  return latest?.decision ?? null;
};

/**
 * Whether a shared shortlist still waits on its client, as the system reads it: the sweep when a reminder is due, and the
 * worker again when the queued email goes (AIV-P1-788). Not once the client answered, the link was taken back, or
 * everyone in the pack has a decision recorded on the job since it was shared, on this pack or another of the job's.
 */
export async function shareWaitsAsSystem(tx: Tx, workspaceId: string, shareId: string): Promise<boolean> {
  const [share] = await tx
    .select({
      packId: packShare.packId,
      sharedAt: packShare.sharedAt,
      jobId: packTable.jobId,
      status: packTable.status,
    })
    .from(packShare)
    .innerJoin(packTable, and(eq(packTable.workspaceId, packShare.workspaceId), eq(packTable.id, packShare.packId)))
    .where(
      and(
        eq(packShare.workspaceId, workspaceId),
        eq(packShare.id, shareId),
        isNull(packShare.respondedAt),
        isNull(packShare.revokedAt),
      ),
    );
  if (!share || share.status === 'decided') return false;
  const members = await tx
    .select({ candidateId: packMember.candidateId })
    .from(packMember)
    .where(and(eq(packMember.workspaceId, workspaceId), eq(packMember.packId, share.packId)));
  const decided = await tx
    .selectDistinct({ candidateId: decision.candidateId })
    .from(decision)
    .innerJoin(packTable, and(eq(packTable.workspaceId, decision.workspaceId), eq(packTable.id, decision.packId)))
    .where(
      and(
        eq(decision.workspaceId, workspaceId),
        eq(packTable.jobId, share.jobId),
        gte(decision.decidedAt, share.sharedAt),
      ),
    );
  const done = new Set(decided.map((d) => d.candidateId));
  return members.some((m) => !done.has(m.candidateId));
}

/** When a person last recorded a decision on the candidate for the job (AIV-P2-193: the candidate's own news). */
export const latestDecisionAtAsSystem = async (tx: Tx, workspaceId: string, candidateId: string, jobId: string) =>
  (
    await tx
      .select({ at: decision.decidedAt })
      .from(decision)
      .innerJoin(packTable, and(eq(packTable.workspaceId, decision.workspaceId), eq(packTable.id, decision.packId)))
      .where(
        and(eq(decision.workspaceId, workspaceId), eq(decision.candidateId, candidateId), eq(packTable.jobId, jobId)),
      )
      .orderBy(desc(decision.decidedAt))
      .limit(1)
  )[0]?.at ?? null;

// The answers a redelivery cannot change: the member is stored `unavailable` and the card shows the snapshot's own
// strengths. That includes Azure's content filter (an interviewer's "Offer her the job." read as a jailbreak, #614) and
// a non-transient AiUnavailable (a 4xx, an answer over the service's token cap, no AI service); a transient one (a
// timeout, an open circuit) is asked again.
const REJECTED = [
  SchemaMismatch,
  InvalidCitation,
  UncitedOutput,
  MissingIdentifiers,
  SourceTooLong,
  ContentFiltered,
  AiUnavailable,
];

type SummaryConfig = {
  ai: Pick<AiClient, 'generateStructured'> | undefined;
  approvedRubric: SummaryPorts['approvedRubric'];
  snapshot: SummaryPorts['snapshot'];
  evidence: SummaryPorts['evidence'];
  recommendations: SummaryPorts['recommendations'];
  identifiersOf: SummaryPorts['identifiersOf'];
  scheduler: Scheduler;
  now?: () => Date;
};

/** The summary job's ports: how each model outcome is classed and how the pack is asked again (for its test). */
export function packSummaryPorts(config: SummaryConfig): SummaryPorts {
  const now = config.now ?? (() => new Date());
  return {
    storeFor: packStore,
    snapshot: config.snapshot,
    approvedRubric: config.approvedRubric,
    evidence: config.evidence,
    recommendations: config.recommendations,
    identifiersOf: config.identifiersOf,
    now,
    // shortcut: the model is called inside the consumer's transaction, member by member, as the meeting-summary job
    // does: a member's worst case is 2 schema x 3 transient attempts x 45 s plus backoff (about 4.5 min), held under
    // the message lock (1 min, renewed for about 5 min), so a large pack on a slow model can lose its lock and be
    // redelivered (each member is still written once). Store each member in its own transaction, or call the model
    // outside it, if pilot packs show redeliveries.
    async summarise({ workspaceId, sources, identifiers }) {
      if (!config.ai) return 'failed';
      const request = summariseMemberRequest(sources);
      try {
        const answer = await config.ai.generateStructured({ ...request, workspaceId, identifiers });
        return { promptVersion: request.promptVersion, answer };
      } catch (error) {
        if (error instanceof BudgetExceeded) return 'budget_exceeded';
        // The error's name only: never a source, the prompt or the answer (AGENTS.md 1.2).
        const logged = { 'workspace.id': workspaceId, 'error.type': (error as Error).name };
        if (error instanceof AiUnavailable && error.transient) {
          log.warn(logged, 'pack member not summarised: model unavailable, asked again later');
          return 'model_unavailable';
        }
        if (!REJECTED.some((kind) => error instanceof kind)) throw error;
        log.warn(logged, 'pack member not summarised');
        return 'failed';
      }
    },
    retryAt: async (workspaceId, payload, at) => {
      await config.scheduler.schedule(
        PACK_SUMMARY_QUEUE,
        newEnvelope(PackReadyV1, { workspaceId, payload, occurredAt: now() }),
        at,
      );
      log.info({ 'workspace.id': workspaceId }, 'pack summaries rescheduled');
    },
  };
}

/**
 * The worker's job `decisions.pack.summarise` (AIV-P2-011), on `PACK_SUMMARY_QUEUE`: after `PackReady.v1` or
 * `PackMembersAdded.v1` it writes each new member's cited strengths, risks, Round 1 finding and recommendation through
 * `decisions.summariseMember`, in the envelope's workspace transaction, once per message id (`decisions.inbox`) and
 * once per member. `ai` undefined (no model configured) stores every member `unavailable`. A spent daily AI budget
 * schedules `PackReady.v1` again for 00:05 UTC the next day, and a transient outage 15 minutes later, for up to 6 hours
 * after the member joined. The reads come from the worker's composition root.
 */
export function createPackSummaryHandlers(config: SummaryConfig): Handler<unknown>[] {
  const ports = packSummaryPorts(config);
  const handler = (event: typeof PackReadyV1 | typeof PackMembersAddedV1, consumer: string) =>
    ({
      event,
      inbox,
      consumer,
      holdsWhileCalling: true,
      handle: (tx, { packId }, envelope) => summarisePack(ports, tx, envelope.workspaceId, packId),
    }) satisfies Handler<{ packId: string; jobId: string }>;
  return [
    handler(PackReadyV1, 'decisions.pack.summarise'),
    handler(PackMembersAddedV1, 'decisions.pack.summarise-added'),
  ];
}

/** Whether the person has a recorded hire, as the system reads it before inviting them to a job (AIV-P2-023). */
export const hiredAsSystem = async (tx: Tx, workspaceId: string, personId: string) =>
  (await packStore(tx).listHired(workspaceId)).some((h) => h.candidateId === personId);
