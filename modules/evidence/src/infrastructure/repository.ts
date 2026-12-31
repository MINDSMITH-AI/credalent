import { anyOf } from '@credalent/db/any-of';
import { inWholeWorkspace } from '@credalent/db/tenant-policy';
import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, exists, getTableColumns, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { EvidenceStore } from '../application/evidence.ts';
import { CODE_READING_SPAN } from '../domain/codeReading.ts';
import { openContradictions, shownAs } from '../domain/corroboration.ts';
import { EvidenceError, isCandidatesWord } from '../domain/evidence.ts';
import { cvText } from './cvParseStore.ts';
import {
  comparison,
  competencyLink,
  cvParse,
  documentRead,
  duplicateFlag,
  evidenceGap,
  item,
  keptRead,
  linkRead,
  mapping,
  mergedPullRequest,
  portalSubmission,
  profileExpansion,
  referenceDetail,
  repositoryRead,
  repositorySkillGrade,
  repositorySkillSignal,
  request,
  requestAnswer,
  requestQuestionAnswer,
  source,
  sourceNote,
  wordsOf,
} from './schema.ts';

/** The words of a typed query, or of names, as a stored text's are made. */
const typedWords = (text: string) => wordsOf(sql`normalize(${text}::text, NFKD)`);

// Search's own column (AIV-P1-794) stays in the database.
const { searchWords: _itemWords, ...itemColumns } = getTableColumns(item);
const { searchWords: _sourceWords, ...sourceColumns } = getTableColumns(source);

/**
 * The evidence store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer;
 * row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function evidenceStore(tx: Tx): EvidenceStore {
  return {
    // shortcut: no limit, so a common word reads the ids of every item that holds it (three ids a row); the caller's access
    // checks come after, and a limit here would lose hits. Page it if a workspace's searches show it.
    search(workspaceId, { candidateIds, query, names, linkedTo }) {
      // The names go as stems, as the query's words do, or "Saras" would find Sara. In a subquery, so it is worked out once.
      const words = sql`(select plainto_tsquery('simple', array_to_string(tsvector_to_array(ts_delete(${typedWords(query)}, tsvector_to_array(${typedWords(names.join(' '))}))), ' ')))`;
      return tx
        .select({ id: item.id, candidateId: item.candidateId, sourceId: item.sourceId })
        .from(item)
        .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
        .where(
          and(
            eq(item.workspaceId, workspaceId),
            anyOf(item.candidateId, candidateIds),
            linkedTo
              ? exists(
                  tx
                    .select({ id: competencyLink.itemId })
                    .from(competencyLink)
                    .where(
                      and(
                        eq(competencyLink.workspaceId, item.workspaceId),
                        eq(competencyLink.itemId, item.id),
                        anyOf(competencyLink.jobId, linkedTo),
                      ),
                    ),
                )
              : // Recorded items only: a mapping run's items and a code reading quote them.
                and(isNull(item.mappingId), sql`${item.excerptSpan} is distinct from ${CODE_READING_SPAN}`),
            sql`(${source.searchWords} || ${item.searchWords}) @@ ${words}`,
          ),
        )
        .orderBy(desc(item.createdAt), desc(item.id));
    },
    async insertReference(workspaceId, sourceId, { calledOn: _day, ...reference }) {
      await tx.insert(referenceDetail).values({ workspaceId, sourceId, ...reference });
    },
    // shortcut: every CV item of every unassessed person, on each Inbox load; page it with the Inbox (loadInbox.ts) when
    // a workspace holds thousands of new applications.
    async cvClaims(workspaceId, candidateIds) {
      if (candidateIds.length === 0) return [];
      return tx
        .select({ candidateId: item.candidateId, excerpt: item.excerpt })
        .from(item)
        .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
        .where(
          and(
            eq(item.workspaceId, workspaceId),
            inArray(item.candidateId, [...candidateIds]),
            // Named on the source too, so its (workspace, candidate) index serves the join.
            inArray(source.candidateId, [...candidateIds]),
            eq(source.kind, 'cv'),
          ),
        );
    },
    // shortcut: every unparsed CV's text on each Inbox and ranking load, as `cvClaims` above; page it with the Inbox.
    async cvTexts(workspaceId, candidateIds) {
      if (candidateIds.length === 0) return [];
      return tx
        .select({ candidateId: cvParse.candidateId, text: cvText })
        .from(cvParse)
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            anyOf(cvParse.candidateId, candidateIds),
            // Not parsed by the model yet, whatever it waits for: a person's pick, the budget or a name.
            ne(cvParse.status, 'parsed'),
            isNotNull(cvParse.read),
            sql`${cvParse.read} -> 'extraction' is null`,
          ),
        );
    },
    // shortcut: every excerpt of everyone considered for a job; match in SQL when a workspace holds thousands of people.
    async excerpts(workspaceId, candidateIds) {
      if (candidateIds.length === 0) return [];
      return tx
        .select({ candidateId: item.candidateId, excerpt: item.excerpt, limit: item.limit })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), anyOf(item.candidateId, candidateIds)));
    },
    async references(workspaceId, candidateId, jobId) {
      const rows = await tx
        .select({ detail: referenceDetail, day: source.capturedAt })
        .from(referenceDetail)
        .innerJoin(
          source,
          and(eq(source.workspaceId, referenceDetail.workspaceId), eq(source.id, referenceDetail.sourceId)),
        )
        .where(
          and(
            eq(referenceDetail.workspaceId, workspaceId),
            eq(referenceDetail.candidateId, candidateId),
            eq(referenceDetail.jobId, jobId),
          ),
        )
        .orderBy(desc(source.capturedAt), desc(source.id));
      return rows.map(({ detail: { workspaceId: _workspace, ...detail }, day }) => ({
        ...detail,
        calledOn: day.toISOString().slice(0, 10),
      }));
    },
    async insert(src, items, links) {
      await tx.insert(source).values(src);
      if (items.length) await tx.insert(item).values(items);
      if (links.length)
        await tx
          .insert(competencyLink)
          .values(links.map((l) => ({ ...l, workspaceId: src.workspaceId })))
          .onConflictDoNothing();
    },
    async link(workspaceId, itemId, { jobId, competencyId, level }) {
      const [found] = await tx
        .select({ candidateId: item.candidateId })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), eq(item.id, itemId)));
      if (!found) return null;
      // Locked, so two people changing an existing level are audited in order; two first links both audit no "before".
      const [before] = await tx
        .select({ level: competencyLink.level })
        .from(competencyLink)
        .where(
          and(
            eq(competencyLink.workspaceId, workspaceId),
            eq(competencyLink.itemId, itemId),
            eq(competencyLink.competencyId, competencyId),
          ),
        )
        .for('update');
      await tx
        .insert(competencyLink)
        .values({ workspaceId, itemId, jobId, competencyId, level })
        .onConflictDoUpdate({
          target: [competencyLink.workspaceId, competencyLink.itemId, competencyLink.competencyId],
          set: { level },
        });
      return { level: before?.level ?? null, candidateId: found.candidateId };
    },
    async list(workspaceId, { candidateId, candidateIds, itemId, itemIds, unmapped }, jobId) {
      // For a job, a mapped item counts only from the candidate's newest mapping run for it (AIV-P1-027).
      const newestRun = (job: string) =>
        tx
          .select({ id: mapping.id })
          .from(mapping)
          .where(
            and(
              eq(mapping.workspaceId, item.workspaceId),
              eq(mapping.candidateId, item.candidateId),
              eq(mapping.jobId, job),
            ),
          )
          .orderBy(desc(mapping.createdAt), desc(mapping.id))
          .limit(1);
      // The whole workspace (AIV-P1-410): under a narrowed job scope another job's structured reference would be hidden
      // from the `not exists` below, and its items listed here.
      // SAFETY: mutation check: these rows read without inWholeWorkspace -> job-scope.test.ts "another job's reference" failed
      const rows = await inWholeWorkspace(tx, () =>
        tx
          .select({ item: itemColumns, source: sourceColumns, via: repositoryRead.via, linkVia: linkRead.via })
          .from(item)
          .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
          // At most one read per source (its primary key); a source with none was not read from a repository link.
          .leftJoin(
            repositoryRead,
            and(eq(repositoryRead.workspaceId, source.workspaceId), eq(repositoryRead.sourceId, source.id)),
          )
          // A link in the CV (AIV-P1-470) says so on its chip, as a repository the CV's profile led to does.
          .leftJoin(linkRead, and(eq(linkRead.workspaceId, source.workspaceId), eq(linkRead.sourceId, source.id)))
          .where(
            and(
              eq(item.workspaceId, workspaceId),
              candidateId === undefined ? undefined : eq(item.candidateId, candidateId),
              candidateIds === undefined ? undefined : inArray(item.candidateId, [...candidateIds]),
              itemId === undefined ? undefined : eq(item.id, itemId),
              itemIds === undefined ? undefined : inArray(item.id, [...itemIds]),
              unmapped ? isNull(item.mappingId) : undefined,
              // A structured reference belongs only to its job and never needs a model to identify its claims.
              unmapped || jobId !== null
                ? sql`not exists (select 1 from ${referenceDetail} ref
              where ref.workspace_id = ${workspaceId} and ref.source_id = ${source.id}
              ${unmapped ? sql`` : sql`and ref.job_id <> ${jobId}`})`
                : undefined,
              jobId === null ? undefined : or(isNull(item.mappingId), sql`${item.mappingId} = (${newestRun(jobId)})`),
            ),
          )
          .orderBy(asc(item.createdAt), asc(item.id)),
      );
      if (rows.length === 0) return [];
      const links = await tx
        .select()
        .from(competencyLink)
        .where(
          and(
            eq(competencyLink.workspaceId, workspaceId),
            inArray(
              competencyLink.itemId,
              rows.map((r) => r.item.id),
            ),
            jobId === null ? undefined : eq(competencyLink.jobId, jobId),
          ),
        );
      // A code reading's item counts only while it is linked: one replaced or withdrawn, or made for another job, is
      // never read back (AIV-P1-194).
      const linked = new Set(links.map((l) => l.itemId));
      const current = rows.filter((r) => r.item.excerptSpan !== CODE_READING_SPAN || linked.has(r.item.id));
      const ids = current.map((r) => r.item.id);
      // An open contradiction shows its items as "Contradictory"; a resolved one, its limit (AIV-P1-029). One with the
      // candidate's answer to an evidence request withholds nothing (AIV-P1-275). The outer columns are qualified by hand:
      // Drizzle renders a one-table select's columns bare, which this subquery would read as its own.
      // Every job's (AIV-P1-410): a contradiction found while mapping another job still stands against the item.
      const comparisons = await inWholeWorkspace(tx, () =>
        tx
          .select({
            ...getTableColumns(comparison),
            withSubmission: sql<boolean>`exists (select 1 from ${item} answered join ${source} answered_source
            on answered_source.workspace_id = answered.workspace_id and answered_source.id = answered.source_id
            where answered.workspace_id = comparison.workspace_id
              and answered.id in (comparison.item_id, comparison.other_item_id)
              and answered_source.kind in ('portal_submission', 'assessment', 'portfolio', 'certification'))`,
          })
          .from(comparison)
          .where(
            and(
              eq(comparison.workspaceId, workspaceId),
              eq(comparison.outcome, 'contradiction'),
              or(inArray(comparison.itemId, ids), inArray(comparison.otherItemId, ids)),
            ),
          ),
      );
      return current.map(({ item: { mappingId: _run, ...own }, source: src, via: repositoryVia, linkVia }) => ({
        ...own,
        ...shownAs(own, comparisons),
        openContradiction: openContradictions(own.id, comparisons).length > 0,
        source: { ...src, via: repositoryVia ?? linkVia },
        competencies: links
          .filter((l) => l.itemId === own.id)
          .map((l) => ({ jobId: l.jobId, competencyId: l.competencyId, level: l.level })),
      }));
    },
    async fingerprints(workspaceId, candidateId) {
      // Serialises comparisons per workspace until commit, so two copies recorded at once still see each other.
      if (candidateId === undefined) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${workspaceId}))`);
      return tx
        .select({ id: source.id, candidateId: source.candidateId, textFingerprint: source.textFingerprint })
        .from(source)
        .where(
          and(
            eq(source.workspaceId, workspaceId),
            candidateId === undefined ? isNotNull(source.textFingerprint) : eq(source.candidateId, candidateId),
          ),
        )
        .orderBy(asc(source.createdAt), asc(source.id));
    },
    async insertFlags(flags) {
      await tx.insert(duplicateFlag).values(flags);
    },
    flags(workspaceId, candidateId) {
      return tx
        .select()
        .from(duplicateFlag)
        .where(
          and(
            eq(duplicateFlag.workspaceId, workspaceId),
            or(eq(duplicateFlag.candidateId, candidateId), eq(duplicateFlag.otherCandidateId, candidateId)),
          ),
        )
        .orderBy(asc(duplicateFlag.createdAt), asc(duplicateFlag.id));
    },
    describe(workspaceId, sourceIds) {
      return tx
        .select({
          id: source.id,
          candidateId: source.candidateId,
          kind: source.kind,
          label: source.label,
          capturedAt: source.capturedAt,
        })
        .from(source)
        .where(and(eq(source.workspaceId, workspaceId), inArray(source.id, [...sourceIds])));
    },
    async resolveFlag(workspaceId, flagId, resolution) {
      const where = and(eq(duplicateFlag.workspaceId, workspaceId), eq(duplicateFlag.id, flagId));
      // Locked, so two people resolving at once are audited in the order they changed it.
      const [before] = await tx.select().from(duplicateFlag).where(where).for('update');
      if (!before) return null;
      await tx.update(duplicateFlag).set(resolution).where(where);
      return before;
    },
    async resolveComparison(workspaceId, comparisonId, resolution, standingItemId) {
      const where = and(
        eq(comparison.workspaceId, workspaceId),
        eq(comparison.id, comparisonId),
        eq(comparison.outcome, 'contradiction'),
      );
      // Locked, so two people resolving at once are audited in the order they changed it.
      const [before] = await tx.select().from(comparison).where(where).for('update');
      if (!before) return null;
      let resolutionStandingSourceId: string | null = null;
      if (standingItemId !== null) {
        if (standingItemId !== before.itemId && standingItemId !== before.otherItemId)
          throw new EvidenceError('standing');
        const [standing] = await tx
          .select({ sourceId: item.sourceId })
          .from(item)
          .where(and(eq(item.workspaceId, workspaceId), eq(item.id, standingItemId)));
        // The pair's items always exist (foreign keys); a missing row would be a broken database.
        if (!standing) throw new Error('comparison item missing');
        resolutionStandingSourceId = standing.sourceId;
      }
      await tx
        .update(comparison)
        .set({ ...resolution, resolutionStandingSourceId })
        .where(where);
      const [run] = await tx
        .select({ rubricVersionId: mapping.rubricVersionId })
        .from(mapping)
        .where(and(eq(mapping.workspaceId, workspaceId), eq(mapping.id, before.mappingId)));
      // A comparison always has its mapping run (foreign key); a missing row would be a broken database.
      if (!run) throw new Error('comparison without a mapping run');
      return { ...before, rubricVersionId: run.rubricVersionId };
    },
    jobBound: (workspaceId, candidateIds) => jobBoundSources(tx, workspaceId, candidateIds),
    async comparisonOf(workspaceId, comparisonId) {
      const [found] = await tx
        .select({ candidateId: comparison.candidateId, jobId: comparison.jobId })
        .from(comparison)
        .where(and(eq(comparison.workspaceId, workspaceId), eq(comparison.id, comparisonId)));
      return found ?? null;
    },
    comparisons(workspaceId, candidateId, jobId) {
      const newest = tx
        .select({ id: mapping.id })
        .from(mapping)
        .where(
          and(eq(mapping.workspaceId, workspaceId), eq(mapping.candidateId, candidateId), eq(mapping.jobId, jobId)),
        )
        .orderBy(desc(mapping.createdAt), desc(mapping.id))
        .limit(1);
      return tx
        .select()
        .from(comparison)
        .where(and(eq(comparison.workspaceId, workspaceId), sql`${comparison.mappingId} = (${newest})`))
        .orderBy(asc(comparison.createdAt), asc(comparison.id));
    },
    async deleteSynthetic(workspaceId) {
      const [real] = await tx
        .select({ id: source.id })
        .from(source)
        .where(and(eq(source.workspaceId, workspaceId), eq(source.synthetic, false)))
        .limit(1);
      if (real) return false;
      await tx.delete(duplicateFlag).where(eq(duplicateFlag.workspaceId, workspaceId));
      await tx.delete(competencyLink).where(eq(competencyLink.workspaceId, workspaceId));
      await tx.delete(mergedPullRequest).where(eq(mergedPullRequest.workspaceId, workspaceId));
      await tx.delete(repositorySkillGrade).where(eq(repositorySkillGrade.workspaceId, workspaceId));
      await tx.delete(repositorySkillSignal).where(eq(repositorySkillSignal.workspaceId, workspaceId));
      await tx.delete(repositoryRead).where(eq(repositoryRead.workspaceId, workspaceId));
      await tx.delete(profileExpansion).where(eq(profileExpansion.workspaceId, workspaceId));
      await tx.delete(cvParse).where(eq(cvParse.workspaceId, workspaceId));
      await tx.delete(documentRead).where(eq(documentRead.workspaceId, workspaceId));
      await tx.delete(linkRead).where(eq(linkRead.workspaceId, workspaceId));
      await tx.delete(keptRead).where(eq(keptRead.workspaceId, workspaceId));
      await tx.delete(sourceNote).where(eq(sourceNote.workspaceId, workspaceId));
      // Requests first: their items reference evidence items; the cascade takes request items and portal tokens.
      await tx.delete(request).where(eq(request.workspaceId, workspaceId));
      await tx.delete(comparison).where(eq(comparison.workspaceId, workspaceId));
      await tx.delete(item).where(eq(item.workspaceId, workspaceId));
      await tx.delete(evidenceGap).where(eq(evidenceGap.workspaceId, workspaceId));
      await tx.delete(mapping).where(eq(mapping.workspaceId, workspaceId));
      await tx.delete(source).where(eq(source.workspaceId, workspaceId));
      return true;
    },
  };
}

/**
 * Which of `itemIds` are more than the candidate's word (`isCandidatesWord`), from the items as stored: also one of an
 * earlier mapping run, which a pack's stored summary may still cite (AIV-P1-306). An item no longer held is not among
 * them: there is nothing left to inspect. Unauthorised: the caller has authorised the record that cites them.
 */
export const readInspectedItemIdsAsSystem = async (
  tx: Tx,
  workspaceId: string,
  itemIds: readonly string[],
): Promise<Set<string>> => {
  if (itemIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: item.id, provenance: item.provenance, strength: item.strength, source: { kind: source.kind } })
    .from(item)
    .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
    .where(and(eq(item.workspaceId, workspaceId), inArray(item.id, [...itemIds])));
  return new Set(rows.filter((row) => !isCandidatesWord(row)).map((row) => row.id));
};

/**
 * Which of `itemIds` are held and are a piece of work, a document or the candidate's words: every item but an
 * interviewer's note (AIV-P1-785). An item no longer held is not among them. Unauthorised, as `readInspectedItemIdsAsSystem`.
 */
export const readItemIdsButNotesAsSystem = async (
  tx: Tx,
  workspaceId: string,
  itemIds: readonly string[],
): Promise<Set<string>> => {
  if (itemIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: item.id })
    .from(item)
    .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
    .where(and(eq(item.workspaceId, workspaceId), inArray(item.id, [...itemIds]), ne(source.kind, 'interview_note')));
  return new Set(rows.map((row) => row.id));
};

/**
 * The sources of these candidates that entered through one job alone, each with that job (ADR-029 point 11): what an
 * evidence request was answered with (a file, a link, a note, a reviewed work sample), a reference call, and an
 * interviewer's summary or scorecard. A source of several jobs has a row for each. Every other source is the person's
 * own proof, shared by their jobs: a CV, a repository, a document or link sent with no request, and a CV's own link
 * that an answer names again (it keeps `via` `cv`).
 */
export async function jobBoundSources(
  tx: Tx,
  workspaceId: string,
  candidateIds: readonly string[],
): Promise<{ sourceId: string; jobId: string }[]> {
  if (candidateIds.length === 0) return [];
  // Over every job (AIV-P1-410): what to hide from a narrowed member is learnt from the jobs they cannot see. Ids only.
  // SAFETY: mutation check: read without inWholeWorkspace -> group-evidence.test.ts "what entered through the other
  // job's request or interview" failed
  return inWholeWorkspace(tx, () => boundSources(tx, workspaceId, candidateIds));
}

async function boundSources(tx: Tx, workspaceId: string, candidateIds: readonly string[]) {
  const answers = await tx
    .selectDistinct({ sourceId: portalSubmission.sourceId, jobId: request.jobId })
    .from(portalSubmission)
    .innerJoin(
      request,
      and(eq(request.workspaceId, portalSubmission.workspaceId), eq(request.id, portalSubmission.requestId)),
    )
    .leftJoin(
      linkRead,
      and(eq(linkRead.workspaceId, portalSubmission.workspaceId), eq(linkRead.sourceId, portalSubmission.sourceId)),
    )
    .where(
      and(
        eq(portalSubmission.workspaceId, workspaceId),
        anyOf(portalSubmission.candidateId, candidateIds),
        or(isNull(linkRead.sourceId), eq(linkRead.via, 'portal')),
      ),
    );
  // One link is one source whoever it was sent to: an answer to each request that names it is that request's job's too.
  // SAFETY: only once the candidate sent the answer: one saved and not sent is shown to nobody (`answersOf`).
  // shortcut: a link first sent as an answer and later added to an application by hand stays the request's, as its
  // mapping does (`requeue`), so a recruiter in a group on the other job reads the added one as not inspected yet.
  const links = await tx
    .selectDistinct({ sourceId: linkRead.sourceId, jobId: request.jobId })
    .from(linkRead)
    .innerJoin(
      requestAnswer,
      and(eq(requestAnswer.workspaceId, linkRead.workspaceId), eq(requestAnswer.link, linkRead.url)),
    )
    .innerJoin(
      request,
      and(
        eq(request.workspaceId, requestAnswer.workspaceId),
        eq(request.id, requestAnswer.requestId),
        eq(request.candidateId, linkRead.candidateId),
        or(eq(request.status, 'answered'), isNotNull(request.ingestedAt)),
      ),
    )
    .where(
      and(eq(linkRead.workspaceId, workspaceId), anyOf(linkRead.candidateId, candidateIds), eq(linkRead.via, 'portal')),
    );
  const references = await tx
    .select({ sourceId: referenceDetail.sourceId, jobId: referenceDetail.jobId })
    .from(referenceDetail)
    .where(and(eq(referenceDetail.workspaceId, workspaceId), anyOf(referenceDetail.candidateId, candidateIds)));
  const interviews = await tx
    .selectDistinct({ sourceId: source.id, jobId: competencyLink.jobId })
    .from(source)
    .innerJoin(item, and(eq(item.workspaceId, source.workspaceId), eq(item.sourceId, source.id)))
    .innerJoin(
      competencyLink,
      and(eq(competencyLink.workspaceId, item.workspaceId), eq(competencyLink.itemId, item.id)),
    )
    .where(
      and(
        eq(source.workspaceId, workspaceId),
        anyOf(source.candidateId, candidateIds),
        eq(source.kind, 'interview_note'),
      ),
    );
  return [...answers, ...links, ...references, ...interviews];
}

/**
 * Whose each of `fileIds` is (ADR-029 point 11, for the files module's reach): the candidate of a source that holds the
 * file, whoever's job it came for (a person's proof is one record), and, for a file an evidence request was answered
 * with, the request's candidate and its job, since an answer is that job's alone. A file nothing here holds is left
 * out. Unauthorised: the caller decides who may open it.
 */
export const readFileOwnersAsSystem = (tx: Tx, workspaceId: string, fileIds: readonly string[]) =>
  // Over every job, as `jobBoundSources` is: an answer on a hidden job must still say whose job it is.
  inWholeWorkspace(tx, () => fileOwners(tx, workspaceId, fileIds));

const fileOwners = async (
  tx: Tx,
  workspaceId: string,
  fileIds: readonly string[],
): Promise<{ fileId: string; candidateId: string; jobId: string | null }[]> => {
  if (fileIds.length === 0) return [];
  const ids = [...fileIds];
  const sources = await tx
    .select({ id: source.id, fileId: source.blobFileId, candidateId: source.candidateId })
    .from(source)
    .where(and(eq(source.workspaceId, workspaceId), inArray(source.blobFileId, ids)));
  // SAFETY: a source made from an evidence request's answer is that request's job's, as the answer row is: the worker's
  // read of the file never opens it to the person's other jobs.
  const bound = Map.groupBy(
    await jobBoundSources(tx, workspaceId, [...new Set(sources.map((s) => s.candidateId))]),
    (b) => b.sourceId,
  );
  const answered = (answer: typeof requestAnswer | typeof requestQuestionAnswer) =>
    tx
      .select({ fileId: answer.fileId, candidateId: request.candidateId, jobId: request.jobId })
      .from(answer)
      .innerJoin(request, and(eq(request.workspaceId, answer.workspaceId), eq(request.id, answer.requestId)))
      .where(and(eq(answer.workspaceId, workspaceId), anyOf(answer.fileId, ids)));
  return [
    ...sources.flatMap(({ id, ...row }) =>
      (bound.get(id)?.map((b) => b.jobId) ?? [null]).map((jobId: string | null) => ({ ...row, jobId })),
    ),
    ...(await answered(requestAnswer)),
    ...(await answered(requestQuestionAnswer)),
  ].flatMap(({ fileId, ...row }) => (fileId ? [{ fileId, ...row }] : []));
};

/**
 * Per person, a value that changes when their evidence does (AIV-P2-021): the count and newest time of what a mapping
 * reads, and their newest CV the model has still to parse (AIV-P2-251). Items a mapping wrote and structured references
 * are left out; nobody with nothing.
 */
export async function evidenceSignatures(tx: Tx, workspaceId: string, candidateIds: readonly string[]) {
  if (candidateIds.length === 0) return new Map<string, string>();
  // Whole workspace (AIV-P1-410): a hidden reference would count its items.
  const rows = await inWholeWorkspace(tx, () =>
    tx
      .select({
        candidateId: item.candidateId,
        count: sql<string>`count(*)`,
        latest: sql<string>`max(${item.createdAt})`,
      })
      .from(item)
      .where(
        and(
          eq(item.workspaceId, workspaceId),
          inArray(item.candidateId, [...candidateIds]),
          isNull(item.mappingId),
          sql`not exists (select 1 from ${referenceDetail} ref
          where ref.workspace_id = ${workspaceId} and ref.source_id = ${item.sourceId})`,
        ),
      )
      .groupBy(item.candidateId),
  );
  const unparsed = await tx
    .select({ candidateId: cvParse.candidateId, newest: sql<string>`max(${cvParse.sourceId}::text)` })
    .from(cvParse)
    .where(
      and(eq(cvParse.workspaceId, workspaceId), anyOf(cvParse.candidateId, candidateIds), eq(cvParse.status, 'read')),
    )
    .groupBy(cvParse.candidateId);
  const signatures = new Map(rows.map((r) => [r.candidateId, `${r.count}:${r.latest}`]));
  // SAFETY: mutation check: left these out -> match-run.test.ts "a new CV" failed (still "checked")
  for (const cv of unparsed) signatures.set(cv.candidateId, `${signatures.get(cv.candidateId) ?? ''}+cv:${cv.newest}`);
  return signatures;
}

/** Whether a read or CV parse of the person is still to come (AIV-P2-021): a match run waits for it. */
export async function readsPending(tx: Tx, workspaceId: string, candidateId: string): Promise<boolean> {
  for (const table of [repositoryRead, linkRead, documentRead, profileExpansion, cvParse]) {
    const [row] = await tx
      .select({ candidateId: table.candidateId })
      .from(table)
      .where(and(eq(table.workspaceId, workspaceId), eq(table.candidateId, candidateId), eq(table.status, 'pending')))
      .limit(1);
    if (row) return true;
  }
  return false;
}
