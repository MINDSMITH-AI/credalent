import { removeOwnersInTx } from '@credalent/ai/search';
import type { Tx } from '@credalent/db/client';
import { and, desc, eq, exists, inArray, isNotNull, isNull, notExists, or, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { PortalSubmissionStore } from '../application/portalSubmissions.ts';
import { SEARCH_OWNER } from '../application/search.ts';
import {
  comparison,
  competencyLink,
  documentRead,
  duplicateFlag,
  item,
  linkRead,
  portalSubmission,
  request,
  requestAnswer,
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
  return {
    async insert(rows) {
      if (rows.length) await tx.insert(portalSubmission).values(rows).onConflictDoNothing();
    },
    async sourcesOf(workspaceId, requestId) {
      const rows = await tx
        .selectDistinct({ sourceId: portalSubmission.sourceId })
        .from(portalSubmission)
        .where(and(eq(portalSubmission.workspaceId, workspaceId), eq(portalSubmission.requestId, requestId)));
      return rows.map((r) => r.sourceId);
    },
    async deleteSources(workspaceId, sourceIds) {
      if (!sourceIds.length) return 0;
      let otherRequestLines = 0;
      const inWorkspace = (t: { workspaceId: PgColumn }) => eq(t.workspaceId, workspaceId);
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
        await tx.delete(competencyLink).where(and(inWorkspace(competencyLink), inArray(competencyLink.itemId, items)));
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
      await tx.delete(linkRead).where(and(inWorkspace(linkRead), inArray(linkRead.sourceId, sourceIds)));
      // Same transaction as the item delete: a failure rolls both back, so no embedding of deleted text stays.
      await removeOwnersInTx(tx, workspaceId, SEARCH_OWNER, items);
      await tx.delete(item).where(and(inWorkspace(item), inArray(item.sourceId, sourceIds)));
      // Its portal_submission rows cascade.
      await tx.delete(source).where(and(inWorkspace(source), inArray(source.id, sourceIds)));
      return otherRequestLines;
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
            exists(
              tx
                .select({ one: sql`1` })
                .from(requestAnswer)
                .where(
                  and(eq(requestAnswer.workspaceId, request.workspaceId), eq(requestAnswer.requestId, request.id)),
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
          link: requestAnswer.link,
          fileId: requestAnswer.fileId,
          // Whether she wrote a note (AIV-P1-286); its words stay in the evidence, never in this read.
          noted: sql<boolean>`${requestAnswer.note} is not null`,
          interview: requestAnswer.interview,
          answeredAt: requestAnswer.updatedAt,
          // The CV link's own address sent again (AIV-P1-500) keeps its source, which no submission row names.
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
        .where(and(eq(portalSubmission.workspaceId, workspaceId), eq(portalSubmission.requestId, sent.id)));
      return {
        requestId: sent.id,
        sentAt: sent.sentAt,
        answered,
        rows: asked.map((a) => ({
          competencyId: a.competencyId,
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
