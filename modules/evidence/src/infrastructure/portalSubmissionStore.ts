import { ANSWER_KINDS, WORK_SAMPLE_LABEL } from '../domain/credentials.ts';
import { removeOwnersInTx } from '@credalent/ai/search';
import type { Tx } from '@credalent/db/client';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  notInArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { PortalSubmissionStore } from '../application/portalSubmissions.ts';
import { SEARCH_OWNER } from '../application/search.ts';
import { referenceLinks } from '../domain/reference.ts';
import {
  credential,
  comparison,
  competencyLink,
  documentRead,
  duplicateFlag,
  item,
  linkRead,
  portalSubmission,
  referenceDetail,
  request,
  requestAnswer,
  requestQuestionAnswer,
  requestItem,
  source,
  sourceNote,
} from './schema.ts';

/** Portal submissions (AIV-P1-042) over a workspace-scoped transaction; filtered by `workspaceId`, RLS the second layer. */
export function portalSubmissionStore(tx: Tx): PortalSubmissionStore {
  const pendingRead = (table: typeof documentRead | typeof linkRead) =>
    tx
      .select({ one: sql`1` })
      .from(portalSubmission)
      .innerJoin(
        table,
        and(eq(table.workspaceId, portalSubmission.workspaceId), eq(table.sourceId, portalSubmission.sourceId)),
      )
      .where(
        and(
          eq(portalSubmission.workspaceId, request.workspaceId),
          eq(portalSubmission.requestId, request.id),
          eq(table.status, 'pending'),
        ),
      );
  /**
   * A reference that confirmed a deleted item backs only what it confirmed that is still there (AIV-P2-116). Returns
   * the jobs of those references.
   */
  async function relinkReferences(workspaceId: string, deleted: string[]) {
    const cited = await tx
      .select()
      .from(referenceDetail)
      .where(
        and(
          eq(referenceDetail.workspaceId, workspaceId),
          sql`exists (select 1 from jsonb_array_elements(${referenceDetail.claims}) claim
            where ${inArray(sql`claim->>'itemId'`, deleted)})`,
        ),
      );
    for (const { sourceId, jobId, origin, claims } of cited) {
      const ids = claims.map((c) => c.itemId);
      const left = await tx
        .select({
          id: item.id,
          kind: source.kind,
          competencyId: competencyLink.competencyId,
          level: competencyLink.level,
        })
        .from(competencyLink)
        .innerJoin(item, and(eq(item.workspaceId, competencyLink.workspaceId), eq(item.id, competencyLink.itemId)))
        .innerJoin(source, and(eq(source.workspaceId, item.workspaceId), eq(source.id, item.sourceId)))
        .where(
          and(eq(competencyLink.workspaceId, workspaceId), eq(competencyLink.jobId, jobId), inArray(item.id, ids)),
        );
      const backs = referenceLinks(
        origin,
        claims,
        left.map(({ id, kind, ...link }) => ({ id, kind, competencies: [link] })),
      );
      const own = await tx
        .select({ id: item.id })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), eq(item.sourceId, sourceId)));
      for (const { id: itemId } of own) {
        await tx
          .delete(competencyLink)
          .where(and(eq(competencyLink.workspaceId, workspaceId), eq(competencyLink.itemId, itemId)));
        if (backs.length)
          await tx.insert(competencyLink).values(backs.map((link) => ({ ...link, workspaceId, itemId, jobId })));
      }
    }
    return cited.map((r) => r.jobId);
  }
  return {
    async insert(rows) {
      // A CV link read again for a later request (AIV-P1-500) moves to the request that had it read.
      if (rows.length)
        await tx
          .insert(portalSubmission)
          .values(rows)
          .onConflictDoUpdate({
            target: [portalSubmission.workspaceId, portalSubmission.sourceId, portalSubmission.competencyId],
            set: { requestId: sql`excluded.request_id` },
          });
    },
    async sourcesOf(workspaceId, requestId) {
      const rows = await tx
        .selectDistinct({ sourceId: portalSubmission.sourceId })
        .from(portalSubmission)
        .where(
          and(
            eq(portalSubmission.workspaceId, workspaceId),
            or(
              eq(portalSubmission.requestId, requestId),
              // SAFETY: another of her requests holds the row of a CV link read again, though she sent its address here
              // too: deleting what she sent here removes what was read from it. Her own link only, never another
              // candidate's with the same address.
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(linkRead)
                  .innerJoin(
                    source,
                    and(eq(source.workspaceId, linkRead.workspaceId), eq(source.id, linkRead.sourceId)),
                  )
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
                    ),
                  )
                  .where(
                    and(
                      eq(linkRead.workspaceId, portalSubmission.workspaceId),
                      eq(linkRead.sourceId, portalSubmission.sourceId),
                      notInArray(source.kind, [...ANSWER_KINDS]),
                      eq(request.id, requestId),
                    ),
                  ),
              ),
            ),
          ),
        );
      return rows.map((r) => r.sourceId);
    },
    async deleteSources(workspaceId, sourceIds) {
      let otherRequestLines = 0;
      const jobIds = new Set<string>();
      if (!sourceIds.length) return { otherRequestLines, jobIds };
      const inWorkspace = (t: { workspaceId: PgColumn }) => eq(t.workspaceId, workspaceId);
      // SAFETY: first, so a read of a CV link under way (AIV-P1-500) either finds it no longer pending and stores
      // nothing, or has committed and what it stored is deleted below.
      const kept = (
        await tx
          .update(linkRead)
          .set({ status: 'not_reachable', title: null })
          .where(
            and(
              inWorkspace(linkRead),
              inArray(linkRead.sourceId, sourceIds),
              inArray(
                linkRead.sourceId,
                tx
                  .select({ id: source.id })
                  .from(source)
                  .where(and(inWorkspace(source), notInArray(source.kind, [...ANSWER_KINDS]))),
              ),
            ),
          )
          .returning({ sourceId: linkRead.sourceId })
      ).map((r) => r.sourceId);
      const made = sourceIds.filter((id) => !kept.includes(id));
      // SAFETY: waits for a mapping run that holds these items (mapping store `holdItems`), so its links are seen below; one
      // that has not stored yet finds them gone and runs again. By id, as `holdItems` locks them, so the two never deadlock.
      await tx
        .select({ id: item.id })
        .from(item)
        .where(and(inWorkspace(item), inArray(item.sourceId, sourceIds)))
        .orderBy(asc(item.id))
        .for('update');
      const items = (
        await tx
          .select({ id: item.id })
          .from(item)
          .where(and(inWorkspace(item), inArray(item.sourceId, sourceIds)))
      ).map((r) => r.id);
      if (items.length) {
        await tx
          .delete(comparison)
          .where(
            and(inWorkspace(comparison), or(inArray(comparison.itemId, items), inArray(comparison.otherItemId, items))),
          );
        const links = await tx
          .delete(competencyLink)
          .where(and(inWorkspace(competencyLink), inArray(competencyLink.itemId, items)))
          .returning({ jobId: competencyLink.jobId });
        for (const { jobId } of links) jobIds.add(jobId);
        // A later request asking about a mapped line of this submission quotes it: it goes too (its answers cascade).
        otherRequestLines = (
          await tx
            .delete(requestItem)
            .where(and(inWorkspace(requestItem), inArray(requestItem.itemId, items)))
            .returning({ requestId: requestItem.requestId })
        ).length;
      }
      await tx
        .delete(duplicateFlag)
        .where(
          and(
            inWorkspace(duplicateFlag),
            or(inArray(duplicateFlag.sourceId, sourceIds), inArray(duplicateFlag.otherSourceId, sourceIds)),
          ),
        );
      await tx.delete(sourceNote).where(and(inWorkspace(sourceNote), inArray(sourceNote.sourceId, sourceIds)));
      await tx.delete(documentRead).where(and(inWorkspace(documentRead), inArray(documentRead.sourceId, sourceIds)));
      await tx.delete(linkRead).where(and(inWorkspace(linkRead), inArray(linkRead.sourceId, made)));
      // Same transaction as the item delete: a failure rolls both back, so no embedding of deleted text stays. The items
      // are locked above, so a vector write that holds one finishes first and a later one finds it gone (AIV-P1-575).
      await removeOwnersInTx(tx, workspaceId, SEARCH_OWNER, items);
      await tx.delete(item).where(and(inWorkspace(item), inArray(item.sourceId, sourceIds)));
      if (items.length) for (const jobId of await relinkReferences(workspaceId, items)) jobIds.add(jobId);
      // Its portal_submission rows cascade.
      await tx.delete(source).where(and(inWorkspace(source), inArray(source.id, made)));
      await tx
        .update(source)
        .set({ textFingerprint: null })
        .where(and(inWorkspace(source), inArray(source.id, kept)));
      await tx
        .delete(portalSubmission)
        .where(and(inWorkspace(portalSubmission), inArray(portalSubmission.sourceId, kept)));
      return { otherRequestLines, jobIds };
    },
    async markIngested(workspaceId, requestId, at) {
      const changed = await tx
        .update(request)
        .set({ ingestedAt: at })
        .where(and(eq(request.workspaceId, workspaceId), eq(request.id, requestId), isNull(request.ingestedAt)))
        .returning({ id: request.id });
      return changed.length === 1;
    },
    async synthetic(workspaceId, requestId) {
      const [row] = await tx
        .select({ all: sql<boolean | null>`bool_and(${item.synthetic})` })
        .from(requestItem)
        .innerJoin(item, and(eq(item.workspaceId, requestItem.workspaceId), eq(item.id, requestItem.itemId)))
        .where(and(eq(requestItem.workspaceId, workspaceId), eq(requestItem.requestId, requestId)));
      // No claim item behind the request (competency asks only, AIV-P1-455): the caller asks the candidate's own flag.
      return row?.all ?? null;
    },
    async scope(workspaceId, candidateId, jobId) {
      const requested = new Map<string, Set<string>>();
      const rows = await tx
        .select({
          sourceId: portalSubmission.sourceId,
          competencyId: portalSubmission.competencyId,
          kind: requestItem.kind,
          requestJobId: request.jobId,
        })
        .from(portalSubmission)
        .innerJoin(
          request,
          and(eq(request.workspaceId, portalSubmission.workspaceId), eq(request.id, portalSubmission.requestId)),
        )
        // A CV link read again for an answer (AIV-P1-500) is the CV's: it maps as any CV link does.
        .innerJoin(
          source,
          and(
            eq(source.workspaceId, portalSubmission.workspaceId),
            eq(source.id, portalSubmission.sourceId),
            inArray(source.kind, [...ANSWER_KINDS]),
          ),
        )
        .leftJoin(
          requestItem,
          and(
            eq(requestItem.workspaceId, portalSubmission.workspaceId),
            eq(requestItem.requestId, portalSubmission.requestId),
            eq(requestItem.competencyId, portalSubmission.competencyId),
          ),
        )
        .where(and(eq(portalSubmission.workspaceId, workspaceId), eq(portalSubmission.candidateId, candidateId)));
      for (const { sourceId, competencyId, kind, requestJobId } of rows) {
        if (kind === 'link') {
          // A link item's answer (AIV-P1-500) names no competency: it backs any competency of the request's job, and
          // none of another job's. SAFETY: an empty set discards every link to it when mapping another job.
          if (requestJobId !== jobId) requested.set(sourceId, requested.get(sourceId) ?? new Set());
          continue;
        }
        requested.set(sourceId, (requested.get(sourceId) ?? new Set()).add(competencyId));
      }
      const deferred = await tx
        .select({ competencyId: requestAnswer.competencyId })
        .from(requestAnswer)
        .innerJoin(
          request,
          and(eq(request.workspaceId, requestAnswer.workspaceId), eq(request.id, requestAnswer.requestId)),
        )
        .where(
          and(
            eq(requestAnswer.workspaceId, workspaceId),
            eq(requestAnswer.interview, true),
            eq(request.candidateId, candidateId),
            eq(request.jobId, jobId),
            inArray(request.status, ['answered', 'closed']),
            isNotNull(request.ingestedAt),
          ),
        );
      return { requested, deferred: new Set(deferred.map((r) => r.competencyId)) };
    },
    // shortcut: a request that asked only for the listed profile (AIV-P1-210) has no request_answer row, so once answered
    // it is not listed here; list it when AIV-P1-042's follow-up (#106) reads the submitted repository.
    async answered(workspaceId, requestedBy) {
      const rows = await tx
        .select({
          requestId: request.id,
          candidateId: request.candidateId,
          jobId: request.jobId,
          ingestedAt: request.ingestedAt,
        })
        .from(request)
        .where(
          and(
            eq(request.workspaceId, workspaceId),
            eq(request.requestedBy, requestedBy),
            eq(request.status, 'answered'),
            isNotNull(request.ingestedAt),
            // Something she sent is left to look at: "Delete what I sent" empties the first two.
            or(
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(requestAnswer)
                  .where(
                    and(eq(requestAnswer.workspaceId, request.workspaceId), eq(requestAnswer.requestId, request.id)),
                  ),
              ),
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(requestQuestionAnswer)
                  .where(
                    and(
                      eq(requestQuestionAnswer.workspaceId, request.workspaceId),
                      eq(requestQuestionAnswer.requestId, request.id),
                    ),
                  ),
              ),
              // A request asking nothing about the work (AIV-P2-229) is listed for its "Practical facts": they are
              // intake's and that deletion does not remove them. One with items keeps today's rule: no answer, no card.
              // shortcut: so listed when she left the whole block empty, which this module cannot see, while a request
              // of optional questions all left empty is not; ask intake from My desk's loader if recruiters open cards
              // that hold nothing.
              and(
                sql`cardinality(${request.factsAsked}) > 0`,
                notExists(
                  tx
                    .select({ one: sql`1` })
                    .from(requestItem)
                    .where(
                      and(eq(requestItem.workspaceId, request.workspaceId), eq(requestItem.requestId, request.id)),
                    ),
                ),
              ),
            ),
            notExists(pendingRead(documentRead)),
            notExists(pendingRead(linkRead)),
          ),
        )
        .orderBy(desc(request.ingestedAt));
      return rows.flatMap((r) => (r.ingestedAt ? [{ ...r, ingestedAt: r.ingestedAt }] : []));
    },
    async answersOf(workspaceId, candidateId, jobId) {
      const [sent] = await tx
        .select({ id: request.id, sentAt: request.sentAt, status: request.status, ingestedAt: request.ingestedAt })
        .from(request)
        .where(
          and(
            eq(request.workspaceId, workspaceId),
            eq(request.candidateId, candidateId),
            eq(request.jobId, jobId),
            isNotNull(request.sentAt),
          ),
        )
        .orderBy(desc(request.sentAt), desc(request.id))
        .limit(1);
      if (!sent?.sentAt) return null;
      // SAFETY: "Save and finish later" stores answers before she sends them; until she does, none is shown or opened.
      const answered = sent.status === 'answered' || (sent.status === 'closed' && sent.ingestedAt !== null);
      // shortcut: a request closed with no answer reads "Waiting for an answer", and one whose answers she deleted
      // ("Delete what I sent") lists every row as "No answer"; give each its own words if recruiters find them unclear.
      const asked = await tx
        .select({
          competencyId: requestItem.competencyId,
          kind: requestItem.kind,
          asksFor: requestItem.asksFor,
          link: requestAnswer.link,
          fileId: requestAnswer.fileId,
          // Whether she wrote a note (AIV-P1-286); its words stay in the evidence, never in this read.
          noted: sql<boolean>`${requestAnswer.note} is not null`,
          interview: requestAnswer.interview,
          answeredAt: requestAnswer.updatedAt,
          // The CV link's own address sent again (AIV-P1-500) keeps its source, which may have no row for this request.
          linkSourceId: linkRead.sourceId,
        })
        .from(requestItem)
        .leftJoin(
          requestAnswer,
          and(
            eq(requestAnswer.workspaceId, requestItem.workspaceId),
            eq(requestAnswer.requestId, requestItem.requestId),
            eq(requestAnswer.competencyId, requestItem.competencyId),
          ),
        )
        .leftJoin(
          linkRead,
          and(
            eq(linkRead.workspaceId, requestAnswer.workspaceId),
            eq(linkRead.candidateId, candidateId),
            eq(linkRead.url, requestAnswer.link),
          ),
        )
        .where(and(eq(requestItem.workspaceId, workspaceId), eq(requestItem.requestId, sent.id)));
      const made = await tx
        .select({ competencyId: portalSubmission.competencyId, sourceId: portalSubmission.sourceId })
        .from(portalSubmission)
        // A reviewed work sample (AIV-P2-114) answers a question, never an item, so it gives no item its status.
        .innerJoin(
          source,
          and(
            eq(source.workspaceId, portalSubmission.workspaceId),
            eq(source.id, portalSubmission.sourceId),
            ne(source.label, WORK_SAMPLE_LABEL),
          ),
        )
        .where(and(eq(portalSubmission.workspaceId, workspaceId), eq(portalSubmission.requestId, sent.id)));
      const recorded = made.length
        ? await tx
            .select()
            .from(credential)
            .where(
              and(
                eq(credential.workspaceId, workspaceId),
                inArray(
                  credential.sourceId,
                  made.map((m) => m.sourceId),
                ),
              ),
            )
        : [];
      const recordFor = (competencyId: string) => {
        const c = recorded.find((r) => made.some((m) => m.competencyId === competencyId && m.sourceId === r.sourceId));
        return (
          c && {
            sourceId: c.sourceId,
            issuer: c.issuer,
            name: c.name,
            awardedOn: c.awardedOn,
            confirmed: c.confirmedAt !== null,
          }
        );
      };
      const withRecord = (competencyId: string) => {
        const found = recordFor(competencyId);
        return found ? { credential: found } : {};
      };
      return {
        requestId: sent.id,
        sentAt: sent.sentAt,
        answered,
        rows: asked.map((a) => ({
          competencyId: a.competencyId,
          ...(a.asksFor && { asksFor: a.asksFor }),
          ...withRecord(a.competencyId),
          // A link item (AIV-P1-500) names no competency: its row is keyed by its source.
          ...(a.kind === 'link' && { linkItem: true as const }),
          // shortcut: one kind per row (cannot share, then file, link, note), though the page lets her give several; show
          // "A link and a note" if recruiters miss the second.
          answer: !answered
            ? null
            : a.interview
              ? 'cannot_share'
              : a.fileId
                ? 'file'
                : a.link
                  ? 'link'
                  : a.noted
                    ? 'note'
                    : null,
          fileId: answered ? a.fileId : null,
          link: answered ? a.link : null,
          answeredAt: answered ? a.answeredAt : null,
          sourceIds: [
            ...new Set([
              ...made.filter((m) => m.competencyId === a.competencyId).map((m) => m.sourceId),
              ...(answered && a.linkSourceId ? [a.linkSourceId] : []),
            ]),
          ],
        })),
      };
    },
  };
}
