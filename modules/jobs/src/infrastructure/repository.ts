import { anyOf } from '@credalent/db/any-of';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { log } from '@credalent/observability';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, or, sql, ne } from 'drizzle-orm';
import type { ApprovedRubricNames, JobStore } from '../application/jobs.ts';
import { normaliseAlias } from '../domain/skills.ts';
import { nameKey, competencyGuide, type CatalogueVersion, type CompetencyGuide } from '../domain/catalogue.ts';
import type { WorkspaceUse } from '../domain/catalogue-usage.ts';
import type { Competency, Job, RubricStatus } from '../domain/job.ts';
import type { Seniority } from '../domain/seniority.ts';
import { jobFactsSchema } from '../domain/job-facts.ts';
import { readPublishedCatalogue } from './catalogue.ts';
import type { SkillRequirement, SkillSnapshot, StoredSkillRequirement } from '../domain/rubric-skills.ts';
import {
  listingDecision,
  competency,
  job,
  jobInScope,
  jobSourceFile,
  publicJob,
  rubricSkill,
  rubricVersion,
  workspaceLibrary,
} from './schema.ts';

// A row that drifted from the schema reads as no facts, so it can never stop the job being opened or saved.
const readFacts = (jobId: string, stored: unknown) => {
  if (stored === null) return null;
  const parsed = jobFactsSchema.safeParse(stored);
  if (parsed.success) return parsed.data;
  log.warn({ area: 'jobs', 'job.id': jobId }, 'job facts unreadable');
  return null;
};

const toJob = ({
  payMinMinor,
  payMaxMinor,
  payCurrency,
  nextDeadlineOn,
  nextDeadlineKind,
  createRequestId: _createRequestId,
  seniorityTrack,
  seniorityLevel,
  facts,
  ...row
}: typeof job.$inferSelect): Job => ({
  ...row,
  facts: readFacts(row.id, facts),
  // The job_seniority_check constraint keeps the pair one of SENIORITY_LEVELS'.
  seniority: seniorityTrack && seniorityLevel ? ({ track: seniorityTrack, level: seniorityLevel } as Seniority) : null,
  nextDeadline: nextDeadlineOn && nextDeadlineKind ? { on: nextDeadlineOn, kind: nextDeadlineKind } : null,
  payBand:
    payMinMinor !== null && payMaxMinor !== null && payCurrency !== null
      ? { minMinor: payMinMinor, maxMinor: payMaxMinor, currency: payCurrency }
      : null,
});

const seniorityColumns = (s: Seniority | null) => ({
  seniorityTrack: s?.track ?? null,
  seniorityLevel: s?.level ?? null,
});

const competencyColumns = {
  name: competency.name,
  evidenceExpected: competency.evidenceExpected,
  candidateEvidence: competency.candidateEvidence,
  weightPercent: competency.weightPercent,
  levelNeeded: competency.levelNeeded,
  type: competency.type,
  origin: competency.origin,
  packKey: competency.packKey,
  packVersion: competency.packVersion,
};

const jobWhere = (workspaceId: string) => and(eq(job.workspaceId, workspaceId), jobInScope(job.id, job.clientId));

// rubric_version_one_approved_idx: at most one row per job.
const approvedOf = and(
  eq(rubricVersion.workspaceId, job.workspaceId),
  eq(rubricVersion.jobId, job.id),
  eq(rubricVersion.status, 'approved'),
);

/**
 * The jobs store over a workspace-scoped transaction. The `workspace_id` and job-scope filters here are the first
 * layer; row-level security on the transaction's settings is the second (ADR-005).
 */
export function jobStore(tx: Tx): JobStore {
  const insertCompetencies = async (workspaceId: string, versionId: string, list: Competency[]) => {
    await tx
      .insert(competency)
      .values(list.map((c, position) => ({ ...c, id: uuidv7(), workspaceId, rubricVersionId: versionId, position })));
  };

  return {
    async insertJob({ payBand, nextDeadline, seniority, ...values }, createRequestId) {
      await tx.insert(job).values({
        ...values,
        ...seniorityColumns(seniority ?? null),
        createRequestId: createRequestId ?? null,
        // Pins the library the job starts under (AIV-P1-559); null while the workspace has none. RLS and the filter scope it.
        libraryRevision: sql`(select ${workspaceLibrary.revision} from ${workspaceLibrary} where ${workspaceLibrary.workspaceId} = ${values.workspaceId})`,
        nextDeadlineOn: nextDeadline?.on ?? null,
        nextDeadlineKind: nextDeadline?.kind ?? null,
        payMinMinor: payBand?.minMinor ?? null,
        payMaxMinor: payBand?.maxMinor ?? null,
        payCurrency: payBand?.currency ?? null,
      });
    },
    async attachSourceFile(workspaceId, jobId, fileId, createdAt) {
      await tx.insert(jobSourceFile).values({ workspaceId, jobId, fileId, createdAt });
    },
    async getJob(workspaceId, jobId, opts) {
      const query = tx
        .select()
        .from(job)
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
      // 'share' (AIV-P1-517): a send holds the job against a close; a close (`true`) waits for it, and it for a close.
      const [row] =
        opts?.lock === 'share' ? await query.for('share') : opts?.lock ? await query.for('update') : await query;
      return row ? toJob(row) : null;
    },
    async jobForRequest(workspaceId, requestId) {
      // Orders two saves with the same id: the second waits for the first to commit, then reads its job.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${requestId}))`);
      const [row] = await tx
        .select()
        .from(job)
        .where(and(jobWhere(workspaceId), eq(job.createRequestId, requestId)));
      return row ? toJob(row) : null;
    },
    async listJobs(workspaceId) {
      const rows = await tx.select().from(job).where(jobWhere(workspaceId)).orderBy(asc(job.createdAt), asc(job.id));
      return rows.map(toJob);
    },
    async jobAccess(workspaceId, jobIds) {
      if (jobIds.length === 0) return [];
      return tx
        .select({
          jobId: job.id,
          clientId: job.clientId,
          stage: job.stage,
          approvedVersionId: rubricVersion.id,
        })
        .from(job)
        .leftJoin(rubricVersion, approvedOf)
        .where(and(jobWhere(workspaceId), anyOf(job.id, jobIds)));
    },
    async competencyTerms(workspaceId, jobIds, type) {
      if (jobIds.length === 0) return { competencies: [], skills: [] };
      const competencies = await tx
        .select({
          jobId: job.id,
          versionId: rubricVersion.id,
          id: competency.id,
          name: competency.name,
          evidenceExpected: competency.evidenceExpected,
        })
        .from(job)
        .innerJoin(rubricVersion, approvedOf)
        .innerJoin(
          competency,
          and(eq(competency.workspaceId, rubricVersion.workspaceId), eq(competency.rubricVersionId, rubricVersion.id)),
        )
        .where(and(jobWhere(workspaceId), anyOf(job.id, jobIds), type && eq(competency.type, type)))
        .orderBy(asc(competency.position));
      const versionIds = [...new Set(competencies.map((c) => c.versionId))];
      const skills = versionIds.length
        ? await tx
            .select({
              versionId: rubricSkill.rubricVersionId,
              skillKey: rubricSkill.skillKey,
              source: rubricSkill.source,
              competencies: rubricSkill.competencies,
              snapshot: rubricSkill.snapshot,
            })
            .from(rubricSkill)
            .where(and(eq(rubricSkill.workspaceId, workspaceId), anyOf(rubricSkill.rubricVersionId, versionIds)))
        : [];
      return { competencies, skills };
    },
    async approvedRubrics(workspaceId, jobIds) {
      if (jobIds.length === 0) return [];
      const rows = await tx
        .select({ jobId: job.id, id: rubricVersion.id, competency: { id: competency.id, name: competency.name } })
        .from(job)
        .innerJoin(rubricVersion, approvedOf)
        .innerJoin(
          competency,
          and(eq(competency.workspaceId, rubricVersion.workspaceId), eq(competency.rubricVersionId, rubricVersion.id)),
        )
        .where(and(jobWhere(workspaceId), anyOf(job.id, jobIds)))
        .orderBy(asc(competency.position));
      const rubrics = new Map<string, ApprovedRubricNames>();
      for (const { competency: named, ...rubric } of rows) {
        const found = rubrics.get(rubric.jobId) ?? { ...rubric, competencies: [] };
        found.competencies.push(named);
        rubrics.set(rubric.jobId, found);
      }
      return [...rubrics.values()];
    },
    // No jobInScope here: callers look states up only for jobs listJobs returned, and RLS scopes rubric_version too.
    rubricStates(workspaceId) {
      return tx
        .select({
          jobId: rubricVersion.jobId,
          approved: sql<boolean>`bool_or(${rubricVersion.status} = 'approved')`,
          latest: sql<RubricStatus>`(array_agg(${rubricVersion.status} order by ${rubricVersion.version} desc))[1]`,
        })
        .from(rubricVersion)
        .where(eq(rubricVersion.workspaceId, workspaceId))
        .groupBy(rubricVersion.jobId);
    },
    async latestVersion(workspaceId, jobId) {
      const [row] = await tx
        .select()
        .from(rubricVersion)
        .where(and(eq(rubricVersion.workspaceId, workspaceId), eq(rubricVersion.jobId, jobId)))
        .orderBy(desc(rubricVersion.version))
        .limit(1);
      return row ?? null;
    },
    async getVersion(workspaceId, versionId) {
      const [row] = await tx
        .select()
        .from(rubricVersion)
        .where(and(eq(rubricVersion.workspaceId, workspaceId), eq(rubricVersion.id, versionId)));
      return row ?? null;
    },
    listVersions(workspaceId, jobId) {
      return tx
        .select()
        .from(rubricVersion)
        .where(and(eq(rubricVersion.workspaceId, workspaceId), eq(rubricVersion.jobId, jobId)))
        .orderBy(desc(rubricVersion.version));
    },
    async approvedVersion(workspaceId, jobId) {
      const [row] = await tx
        .select()
        .from(rubricVersion)
        .where(
          and(
            eq(rubricVersion.workspaceId, workspaceId),
            eq(rubricVersion.jobId, jobId),
            eq(rubricVersion.status, 'approved'),
          ),
        );
      return row ?? null;
    },
    async competencies(workspaceId, versionId) {
      const rows = await tx
        .select(competencyColumns)
        .from(competency)
        .where(and(eq(competency.workspaceId, workspaceId), eq(competency.rubricVersionId, versionId)))
        .orderBy(asc(competency.position));
      // Only when stated (AIV-P1-374), so a rubric without candidate-facing text reads as it did before.
      return rows.map(({ candidateEvidence, ...c }) => (candidateEvidence === null ? c : { ...c, candidateEvidence }));
    },
    competencyNames(workspaceId, versionId) {
      return tx
        .select({
          id: competency.id,
          name: competency.name,
          packKey: competency.packKey,
          packVersion: competency.packVersion,
        })
        .from(competency)
        .where(and(eq(competency.workspaceId, workspaceId), eq(competency.rubricVersionId, versionId)))
        .orderBy(asc(competency.position));
    },
    async skills(workspaceId, versionId) {
      const rows = await tx
        .select()
        .from(rubricSkill)
        .where(and(eq(rubricSkill.workspaceId, workspaceId), eq(rubricSkill.rubricVersionId, versionId)))
        .orderBy(asc(rubricSkill.position));
      return rows.map((r): StoredSkillRequirement => ({
        skillKey: r.skillKey,
        source: r.source,
        competencies: r.competencies,
        levelNeeded: r.levelNeeded,
        type: r.type,
        weightPercent: r.weightPercent,
        snapshot: r.snapshot,
      }));
    },
    async replaceSkills(workspaceId, versionId, list: readonly SkillRequirement[]) {
      await tx
        .delete(rubricSkill)
        .where(and(eq(rubricSkill.workspaceId, workspaceId), eq(rubricSkill.rubricVersionId, versionId)));
      if (list.length > 0)
        await tx.insert(rubricSkill).values(
          list.map((r, position) => ({
            id: uuidv7(),
            workspaceId,
            rubricVersionId: versionId,
            position,
            skillKey: r.skillKey,
            source: r.source,
            competencies: r.competencies,
            levelNeeded: r.levelNeeded,
            type: r.type,
            weightPercent: r.weightPercent,
          })),
        );
    },
    async setSkillSnapshots(workspaceId, versionId, snapshots: ReadonlyMap<string, SkillSnapshot>) {
      for (const [skillKey, snapshot] of snapshots)
        await tx
          .update(rubricSkill)
          .set({ snapshot })
          .where(
            and(
              eq(rubricSkill.workspaceId, workspaceId),
              eq(rubricSkill.rubricVersionId, versionId),
              eq(rubricSkill.skillKey, skillKey),
            ),
          );
    },
    async insertVersion(version, list) {
      await tx.insert(rubricVersion).values(version);
      await insertCompetencies(version.workspaceId, version.id, list);
    },
    async replaceDraft(version, list) {
      const where = and(eq(rubricVersion.workspaceId, version.workspaceId), eq(rubricVersion.id, version.id));
      await tx
        .update(rubricVersion)
        .set({
          successStatement: version.successStatement,
          changeNote: version.changeNote,
          status: version.status,
          revision: version.revision,
          catalogueVersion: version.catalogueVersion,
        })
        .where(where);
      await tx
        .delete(competency)
        .where(and(eq(competency.workspaceId, version.workspaceId), eq(competency.rubricVersionId, version.id)));
      await insertCompetencies(version.workspaceId, version.id, list);
    },
    rubricApprovals(workspaceId, approvedSince) {
      return tx
        .select({
          jobId: job.id,
          title: job.title,
          hiringOwnerUserId: job.hiringOwnerUserId,
          versionId: rubricVersion.id,
          version: rubricVersion.version,
          status: rubricVersion.status,
          approvedAt: rubricVersion.approvedAt,
          approvedBy: rubricVersion.approvedBy,
          sentAt: sql<Date>`coalesce(${rubricVersion.submittedAt}, ${rubricVersion.createdAt})`.mapWith(
            rubricVersion.createdAt,
          ),
        })
        .from(rubricVersion)
        .innerJoin(job, and(eq(job.workspaceId, rubricVersion.workspaceId), eq(job.id, rubricVersion.jobId)))
        .where(
          and(
            jobWhere(workspaceId),
            or(
              and(eq(rubricVersion.status, 'awaiting_approval'), ne(job.stage, 'closed')),
              and(eq(rubricVersion.status, 'approved'), gte(rubricVersion.approvedAt, approvedSince)),
            ),
          ),
        )
        .orderBy(asc(job.createdAt), asc(job.id), asc(rubricVersion.version));
    },
    async openRubrics(workspaceId) {
      const rows = await tx
        .select({
          jobId: job.id,
          title: job.title,
          version: rubricVersion.version,
          status: rubricVersion.status,
          since: rubricVersion.createdAt,
        })
        .from(rubricVersion)
        .innerJoin(job, and(eq(job.workspaceId, rubricVersion.workspaceId), eq(job.id, rubricVersion.jobId)))
        .where(
          and(jobWhere(workspaceId), ne(job.stage, 'closed'), inArray(rubricVersion.status, ['draft', 'returned'])),
        )
        .orderBy(asc(job.createdAt), asc(job.id));
      return rows.flatMap(({ status, ...row }) =>
        status === 'draft' || status === 'returned' ? [{ ...row, status }] : [],
      );
    },
    async setHiringOwner(workspaceId, jobId, hiringOwnerUserId) {
      await tx
        .update(job)
        .set({ hiringOwnerUserId })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async setDetails(workspaceId, jobId, { nextDeadline, seniority, ...details }) {
      await tx
        .update(job)
        .set({
          ...details,
          ...(seniority !== undefined && seniorityColumns(seniority)),
          ...(nextDeadline !== undefined && {
            nextDeadlineOn: nextDeadline?.on ?? null,
            nextDeadlineKind: nextDeadline?.kind ?? null,
          }),
        })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async setStage(workspaceId, jobId, stage, at, stageBeforeClose = null) {
      await tx
        .update(job)
        .set({ stage, stageBeforeClose, stageChangedAt: at, closedAt: stage === 'closed' ? at : null })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async setPublication(workspaceId, jobId, publication) {
      await tx
        .update(job)
        .set(publication)
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async setCodeReading(workspaceId, jobId, on) {
      await tx
        .update(job)
        .set({ codeReading: on })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async showEvidenceToCandidates(workspaceId, versionId) {
      await tx
        .update(competency)
        .set({ candidateEvidence: sql`${competency.evidenceExpected}` })
        .where(
          and(
            eq(competency.workspaceId, workspaceId),
            eq(competency.rubricVersionId, versionId),
            isNull(competency.candidateEvidence),
          ),
        );
    },
    async setHidden(workspaceId, jobId, hidden) {
      await tx
        .update(job)
        .set({ hiddenFromCandidates: hidden })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
      // A choice made after "Remove" is the one an accepted appeal puts back (AIV-P5-062). "Remove" itself hides the job
      // before it adds its own row, so it only touches older ones, which no longer decide anything.
      await tx
        .update(listingDecision)
        .set({ hiddenBefore: hidden })
        .where(
          and(
            eq(listingDecision.workspaceId, workspaceId),
            eq(listingDecision.jobId, jobId),
            eq(listingDecision.decision, 'removed'),
            isNull(listingDecision.outcome),
          ),
        );
    },
    async setPublicSlug(workspaceId, jobId, slug) {
      await tx
        .update(job)
        .set({ publicSlug: slug })
        .where(and(jobWhere(workspaceId), eq(job.id, jobId)));
    },
    async setPublicJobListed(workspaceId, jobId, listed) {
      await tx
        .update(publicJob)
        .set({ listed })
        .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
    },
    async upsertPublicJob({ jobId, workspaceId, slug, listing, postedAt, listed }) {
      const values = {
        title: listing.title,
        jobType: listing.jobType,
        descriptor: listing.descriptor,
        location: listing.location,
        payMinMinor: listing.payBand?.minMinor ?? null,
        payMaxMinor: listing.payBand?.maxMinor ?? null,
        payCurrency: listing.payBand?.currency ?? null,
        description: listing.description,
        contract: listing.contract,
        workPattern: listing.workPattern,
        competencies: listing.competencies,
        applicationsOpenOn: listing.applicationsOpenOn,
        applicationsCloseOn: listing.applicationsCloseOn,
        postedAt,
        open: true,
        listed,
        // A changed listing waits for a person again (#530).
        moderation: null,
      };
      await tx
        .insert(publicJob)
        .values({ jobId, workspaceId, slug, ...values })
        .onConflictDoUpdate({ target: publicJob.jobId, set: values });
    },
    async publicSlug(workspaceId, jobId) {
      const [row] = await tx
        .select({ slug: publicJob.slug })
        .from(publicJob)
        .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
      return row?.slug ?? null;
    },
    async closePublicJob(workspaceId, jobId) {
      await tx
        .update(publicJob)
        .set({ open: false })
        .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
    },
    async pausePublicJobs(workspaceId, paused) {
      await tx.update(publicJob).set({ paused }).where(eq(publicJob.workspaceId, workspaceId));
    },
    async setStatus(workspaceId, versionId, status, change) {
      await tx
        .update(rubricVersion)
        .set({ status, ...change })
        .where(and(eq(rubricVersion.workspaceId, workspaceId), eq(rubricVersion.id, versionId)));
    },
    // Approved and superseded versions too: the frozen-version triggers let a synthetic job's go (AIV-P1-067).
    async deleteSyntheticJobs(workspaceId) {
      const [real] = await tx
        .select({ id: job.id })
        .from(job)
        .where(and(eq(job.workspaceId, workspaceId), eq(job.synthetic, false)))
        .limit(1);
      if (real) return false;
      await tx.delete(publicJob).where(eq(publicJob.workspaceId, workspaceId));
      await tx.delete(rubricSkill).where(eq(rubricSkill.workspaceId, workspaceId));
      await tx.delete(competency).where(eq(competency.workspaceId, workspaceId));
      await tx.delete(rubricVersion).where(eq(rubricVersion.workspaceId, workspaceId));
      await tx.delete(job).where(eq(job.workspaceId, workspaceId));
      return true;
    },
  };
}

/**
 * How many jobs the workspace has, every stage included, for the operator console (ADR-012 point 6). Over the
 * workspace's scoped transaction with the job scope set to all for this transaction only: a count, never a job's fields.
 */
export async function countJobs(tx: Tx, workspaceId: string): Promise<number> {
  await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
  const [found] = await tx.select({ n: count() }).from(job).where(eq(job.workspaceId, workspaceId));
  return found?.n ?? 0;
}

/**
 * What the workspace's jobs use of the catalogue (AIV-P1-555, ADR-012 point 6): jobs per job type, per pack, per pack
 * competency and other competency (by the name the rubric holds) and per required platform skill, with the job scope set
 * to all for this transaction only. Counts only; `mergeUse` keeps the catalogue's own, so no title or wording of the
 * workspace leaves.
 */
export async function catalogueUse(
  tx: Tx,
  workspaceId: string,
  platformCompetencies: readonly string[],
): Promise<WorkspaceUse> {
  await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
  const types = await tx
    .select({ key: job.jobType, n: count() })
    .from(job)
    .where(eq(job.workspaceId, workspaceId))
    .groupBy(job.jobType);
  const name = sql<string>`btrim(regexp_replace(lower(${competency.name}), '[[:space:]]+', ' ', 'g'))`;
  const jobs = sql<number>`count(distinct ${rubricVersion.jobId})::int`;
  // Each job's current rubric only: the approved one, or with none yet the newest. What an older one held is not used.
  const current = sql`${rubricVersion.version} = (select coalesce(max(v.version) filter (where v.status = 'approved'),
    max(v.version)) from ${rubricVersion} v where v.workspace_id = ${rubricVersion.workspaceId}
    and v.job_id = ${rubricVersion.jobId})`;
  const fromPacks = tx
    .select({ pack: competency.packKey, name, n: jobs })
    .from(competency)
    .innerJoin(
      rubricVersion,
      and(eq(rubricVersion.workspaceId, competency.workspaceId), eq(rubricVersion.id, competency.rubricVersionId)),
    )
    .where(and(eq(competency.workspaceId, workspaceId), isNotNull(competency.packKey), current));
  const byCompetency = await fromPacks.groupBy(competency.packKey, name);
  const byPack = await tx
    .select({ pack: competency.packKey, n: jobs })
    .from(competency)
    .innerJoin(
      rubricVersion,
      and(eq(rubricVersion.workspaceId, competency.workspaceId), eq(rubricVersion.id, competency.rubricVersionId)),
    )
    .where(and(eq(competency.workspaceId, workspaceId), isNotNull(competency.packKey), current))
    .groupBy(competency.packKey);
  const byOther = await tx
    .select({ name, n: jobs })
    .from(competency)
    .innerJoin(
      rubricVersion,
      and(eq(rubricVersion.workspaceId, competency.workspaceId), eq(rubricVersion.id, competency.rubricVersionId)),
    )
    .where(
      and(
        eq(competency.workspaceId, workspaceId),
        isNull(competency.packKey),
        inArray(name, platformCompetencies.map(nameKey)),
        current,
      ),
    )
    .groupBy(name);
  const bySkill = await tx
    .select({ key: rubricSkill.skillKey, n: jobs })
    .from(rubricSkill)
    .innerJoin(
      rubricVersion,
      and(eq(rubricVersion.workspaceId, rubricSkill.workspaceId), eq(rubricVersion.id, rubricSkill.rubricVersionId)),
    )
    .where(and(eq(rubricSkill.workspaceId, workspaceId), eq(rubricSkill.source, 'platform'), current))
    .groupBy(rubricSkill.skillKey);
  return {
    skills: Object.fromEntries(bySkill.map((r) => [r.key, r.n])),
    platformCompetencies: Object.fromEntries(byOther.map((r) => [r.name, r.n])),
    jobTypes: Object.fromEntries(types.map((r) => [r.key, r.n])),
    packs: Object.fromEntries(byPack.map((r) => [r.pack ?? '', r.n])),
    competencies: Object.fromEntries(byCompetency.map((r) => [`${r.pack}:${r.name}`, r.n])),
  };
}

/**
 * The job's approved rubric version id and its competencies in order, for a worker job in the workspace's scoped
 * transaction (AIV-P1-072), with the job scope lifted to all for these two reads only: a worker acts for the workspace,
 * not for a member with job grants.
 */
export async function approvedRubric(
  tx: Tx,
  workspaceId: string,
  jobId: string,
): Promise<{
  id: string;
  skills?: import('../domain/rubric-skills.ts').ApprovedSkill[];
  competencies: (Pick<Competency, 'name' | 'evidenceExpected' | 'weightPercent' | 'levelNeeded' | 'type'> & {
    skillNames?: string[];
    id: string;
    /** The candidate-facing wording (AIV-P1-374), or null; only the candidate site reads it. */
    candidateEvidence: string | null;
    /** The domain pack that seeded it (AIV-P1-064), or null; the first pass asks a QA job for automation code (AIV-P1-020). */
    packKey: string | null;
  })[];
} | null> {
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  try {
    return await readApproved(tx, workspaceId, jobId);
  } finally {
    // Put the caller's scope back, so a member's transaction never keeps the lifted scope.
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`);
  }
}

/**
 * The guide of each competency of the job's approved rubric, by competency id (AIV-P1-557): its level descriptions,
 * indicators and code anchors from the catalogue version it was seeded from, so a later catalogue never changes them.
 * Competencies with none are left out. Read as `approvedRubric` is, with the job scope lifted for this read only.
 */
export async function rubricGuides(tx: Tx, workspaceId: string, jobId: string): Promise<Map<string, CompetencyGuide>> {
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  try {
    const [found] = await tx
      .select({ id: rubricVersion.id, catalogueVersion: rubricVersion.catalogueVersion, jobType: job.jobType })
      .from(rubricVersion)
      .innerJoin(job, and(eq(job.workspaceId, rubricVersion.workspaceId), eq(job.id, rubricVersion.jobId)))
      .where(
        and(
          eq(rubricVersion.workspaceId, workspaceId),
          eq(rubricVersion.jobId, jobId),
          eq(rubricVersion.status, 'approved'),
        ),
      );
    const guides = new Map<string, CompetencyGuide>();
    if (!found || found.catalogueVersion === null) return guides;
    const rows = await tx
      .select({
        id: competency.id,
        name: competency.name,
        packKey: competency.packKey,
        packVersion: competency.packVersion,
      })
      .from(competency)
      .where(and(eq(competency.workspaceId, workspaceId), eq(competency.rubricVersionId, found.id)));
    const catalogues = new Map<number, CatalogueVersion>();
    for (const row of rows) {
      const version = row.packVersion ?? found.catalogueVersion;
      let catalogue = catalogues.get(version);
      if (!catalogue) catalogues.set(version, (catalogue = await readPublishedCatalogue(tx, version)));
      const guide = competencyGuide(catalogue, found.jobType, row.packKey, row.name);
      if (guide) guides.set(row.id, guide);
    }
    return guides;
  } finally {
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`);
  }
}

/** Whether a person turned the code reading on for this open job (AIV-P1-194), for the worker. */
export async function codeReadingOn(tx: Tx, workspaceId: string, jobId: string): Promise<boolean> {
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  try {
    const [row] = await tx
      .select({ on: job.codeReading })
      .from(job)
      .where(and(eq(job.workspaceId, workspaceId), eq(job.id, jobId), ne(job.stage, 'closed')));
    return row?.on === true;
  } finally {
    // Put the caller's scope back, as `approvedRubric` does.
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`);
  }
}

/** The job's title, stage, client and hiring owner as the system reads them, with the job scope lifted for this read only. */
export async function jobAsSystem(tx: Tx, workspaceId: string, jobId: string) {
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  try {
    const [found] = await tx
      .select({ title: job.title, stage: job.stage, clientId: job.clientId, hiringOwnerUserId: job.hiringOwnerUserId })
      .from(job)
      .where(and(eq(job.workspaceId, workspaceId), eq(job.id, jobId)));
    return found ?? null;
  } finally {
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`);
  }
}

/** Who approved a scoring guide version, as the system reads it (the bell, AIV-P1-788); null when nobody did. */
export async function rubricApproverAsSystem(tx: Tx, workspaceId: string, versionId: string) {
  // The job scope lifted for this read only, as `jobAsSystem` does.
  const [before] = await tx.execute<{ scope: string | null }>(
    sql`select current_setting('app.job_scope', true) as scope, set_config('app.job_scope', 'all', true)`,
  );
  try {
    const [found] = await tx
      .select({ approvedBy: rubricVersion.approvedBy })
      .from(rubricVersion)
      .where(and(eq(rubricVersion.workspaceId, workspaceId), eq(rubricVersion.id, versionId)));
    return found?.approvedBy ?? null;
  } finally {
    await tx.execute(sql`select set_config('app.job_scope', ${before?.scope ?? ''}, true)`);
  }
}

/**
 * The job's title for the candidate upload portal (AIV-P1-041), as the system in the workspace's scoped transaction,
 * with the job scope lifted for this read only, as `approvedRubric` does; null when the workspace has no such job.
 */
export const jobTitle = async (tx: Tx, workspaceId: string, jobId: string): Promise<string | null> =>
  (await jobAsSystem(tx, workspaceId, jobId))?.title ?? null;

/** The job's hiring owner's user id as the system reads it (AIV-P2-026); null with none, or no such job. */
export const jobHiringOwner = async (tx: Tx, workspaceId: string, jobId: string): Promise<string | null> =>
  (await jobAsSystem(tx, workspaceId, jobId))?.hiringOwnerUserId ?? null;

async function readApproved(tx: Tx, workspaceId: string, jobId: string) {
  const [version] = await tx
    .select({ id: rubricVersion.id, catalogue: rubricVersion.catalogueVersion })
    .from(rubricVersion)
    .where(
      and(
        eq(rubricVersion.workspaceId, workspaceId),
        eq(rubricVersion.jobId, jobId),
        eq(rubricVersion.status, 'approved'),
      ),
    );
  if (!version) return null;
  const competencies = await tx
    .select({
      id: competency.id,
      name: competency.name,
      evidenceExpected: competency.evidenceExpected,
      candidateEvidence: competency.candidateEvidence,
      weightPercent: competency.weightPercent,
      levelNeeded: competency.levelNeeded,
      type: competency.type,
      packKey: competency.packKey,
    })
    .from(competency)
    .where(and(eq(competency.workspaceId, workspaceId), eq(competency.rubricVersionId, version.id)))
    .orderBy(asc(competency.position));
  const required = await jobStore(tx).skills(workspaceId, version.id);
  if (!required.length) return { id: version.id, competencies };
  // Older approvals pinned a catalogue version and only the required level. Never consult the live library.
  const legacy =
    version.catalogue !== null && required.some((r) => !r.snapshot?.evaluation && r.source === 'platform')
      ? await readPublishedCatalogue(tx, version.catalogue)
      : null;
  const skills = required.map(({ snapshot, ...r }) => {
    if (!snapshot) throw new Error('Missing approved skill snapshot');
    const assigned = competencies.filter((c) => r.competencies.some((n) => nameKey(n) === nameKey(c.name)));
    const prior = r.source === 'platform' ? legacy?.skills.find((s) => s.key === r.skillKey) : undefined;
    const aliases = prior?.aliases.map((a) => a.alias) ?? [];
    const others = new Set(
      legacy?.skills
        .filter((s) => s !== prior)
        .flatMap((s) => [s.name, ...s.aliases.map((a) => a.alias)])
        .map(normaliseAlias),
    );
    const evaluation = snapshot.evaluation ?? {
      aliases,
      levels: Array.from({ length: 5 }, (_, i) =>
        i + 1 === r.levelNeeded ? snapshot.levelText : (prior?.levels[(i + 1) as keyof typeof prior.levels] ?? null),
      ),
      ambiguous: [snapshot.name, ...aliases].filter((n) => others.has(normaliseAlias(n))),
      links: prior?.links ?? [],
    };
    return {
      ...r,
      competencies: assigned.map((c) => c.name),
      name: snapshot.name,
      ...evaluation,
      links: evaluation.links.filter((l) =>
        assigned.some((c) => nameKey(c.name) === nameKey(l.competency) && c.packKey === l.packKey),
      ),
    };
  });
  return {
    id: version.id,
    skills,
    competencies: competencies.map((c) => ({
      ...c,
      skillNames: skills.filter((s) => s.competencies.includes(c.name)).map((s) => s.name),
    })),
  };
}
