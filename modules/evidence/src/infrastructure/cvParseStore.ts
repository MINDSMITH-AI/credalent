import { anyOf } from '@credalent/db/any-of';
import type { Tx } from '@credalent/db/client';
import { and, asc, count, desc, eq, getTableColumns, inArray, isNotNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { CvParseStore } from '../application/cvParse.ts';
import { cvParse, documentRead, item, linkRead, repositoryRead, source, sourceNote } from './schema.ts';

// The kept read is a whole CV's text: only `keptRead` and `keptTexts` load it.
const { read: _read, ...parseColumns } = getTableColumns(cvParse);

/** A kept read's text alone, not the layout around it. `->`, never `->>`: that refuses the NUL a CV's text can hold. */
export const cvText = sql<string>`${cvParse.read} -> 'layout' -> 'content'`;

/** CV parses over a workspace-scoped transaction: the workspace filter here, row-level security below it. */
export function cvParseStore(tx: Tx): CvParseStore {
  return {
    async insertOrGet(src) {
      const fileId = src.blobFileId;
      // A null file id never conflicts (nulls are distinct), so it would bypass the one-source-per-file guard.
      if (!fileId) throw new Error('a cv source needs its file id');
      // ON CONFLICT waits for a concurrent insert of the same candidate and file, so two deliveries at once keep one.
      const [inserted] = await tx
        .insert(source)
        .values(src)
        .onConflictDoNothing({
          target: [source.workspaceId, source.candidateId, source.blobFileId],
          where: sql`${source.kind} = 'cv'`,
        })
        .returning({ id: source.id });
      if (inserted) {
        const { workspaceId, id: sourceId, candidateId, createdAt: requestedAt } = src;
        await tx.insert(cvParse).values({ workspaceId, sourceId, candidateId, status: 'pending', requestedAt });
        return null;
      }
      const [existing] = await tx
        .select({ id: source.id })
        .from(source)
        .where(
          and(
            eq(source.workspaceId, src.workspaceId),
            eq(source.candidateId, src.candidateId),
            eq(source.kind, 'cv'),
            eq(source.blobFileId, fileId),
          ),
        );
      if (!existing) throw new Error('cv source conflict but no cv source for this candidate and file');
      return existing.id;
    },
    async find(workspaceId, sourceId) {
      const [row] = await tx
        .select({ parse: parseColumns, source })
        .from(cvParse)
        .innerJoin(source, and(eq(source.workspaceId, cvParse.workspaceId), eq(source.id, cvParse.sourceId)))
        .where(and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.sourceId, sourceId)));
      return row ?? null;
    },
    async pendingForFile(workspaceId, fileId) {
      const rows = await tx
        .select({ sourceId: cvParse.sourceId })
        .from(cvParse)
        .innerJoin(source, and(eq(source.workspaceId, cvParse.workspaceId), eq(source.id, cvParse.sourceId)))
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            eq(source.blobFileId, fileId),
            inArray(cvParse.status, ['pending', 'failed']),
          ),
        );
      return rows.map((r) => r.sourceId);
    },
    async finish(workspaceId, sourceId, status) {
      const updated = await tx
        .update(cvParse)
        // A re-read that ends failed (its last delivery gave up) leaves the CV parsed: its claims and score stand.
        .set({
          status: sql`case when ${cvParse.reread} and ${status} = 'failed' then 'parsed' else ${status} end`,
          reread: false,
        })
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            eq(cvParse.sourceId, sourceId),
            inArray(cvParse.status, ['pending', 'waiting', 'failed']),
            // SAFETY: someone picked while their CV was being read is never left waiting to be picked.
            status === 'read' ? eq(cvParse.picked, false) : undefined,
          ),
        )
        .returning({ sourceId: cvParse.sourceId });
      return updated.length > 0;
    },
    async pick(workspaceId, candidateId, at) {
      const theirs = and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.candidateId, candidateId));
      // First those still being read: a read finishing meanwhile is then either stopped by this or seen below.
      await tx
        .update(cvParse)
        .set({ picked: true })
        .where(and(theirs, inArray(cvParse.status, ['pending', 'failed'])));
      const rows = await tx
        .update(cvParse)
        .set({ status: 'pending', picked: true, requestedAt: at })
        .where(and(theirs, inArray(cvParse.status, ['read', 'waiting', 'needs_name'])))
        .returning({ sourceId: cvParse.sourceId });
      return rows.map((r) => r.sourceId);
    },
    async awaited(workspaceId, candidateId) {
      const rows = await tx
        .select({ status: cvParse.status })
        .from(cvParse)
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            eq(cvParse.candidateId, candidateId),
            or(eq(cvParse.status, 'read'), and(cvParse.picked, inArray(cvParse.status, ['pending', 'waiting']))),
          ),
        );
      return new Set(rows.map((r) => r.status));
    },
    async keptTexts(workspaceId, candidateIds) {
      if (candidateIds.length === 0) return [];
      return tx
        .select({ candidateId: cvParse.candidateId, text: cvText })
        .from(cvParse)
        .where(
          and(eq(cvParse.workspaceId, workspaceId), anyOf(cvParse.candidateId, candidateIds), isNotNull(cvParse.read)),
        );
    },
    async keptRead(workspaceId, readKey) {
      const [row] = await tx
        .select({ read: cvParse.read })
        .from(cvParse)
        .where(and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.readKey, readKey)))
        // One the model has parsed first: it costs nothing again.
        .orderBy(sql`${cvParse.read} -> 'extraction' is null`)
        .limit(1);
      return row?.read ?? null;
    },
    async keepRead(workspaceId, sourceId, readKey, read) {
      await tx
        .update(cvParse)
        .set({ readKey, read })
        .where(and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.sourceId, sourceId)));
    },
    async hasItems(workspaceId, sourceId) {
      const [row] = await tx
        .select({ id: item.id })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), eq(item.sourceId, sourceId)))
        .limit(1);
      return !!row;
    },
    async reread(workspaceId, sourceId, at, staleBefore) {
      const rows = await tx
        .update(cvParse)
        // Only a CV already parsed is read for its links alone; any other gets its first full parse.
        .set({
          status: 'pending',
          requestedAt: at,
          reread: sql`${cvParse.reread} or ${cvParse.status} = 'parsed'`,
          linksQueued: null,
        })
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            eq(cvParse.sourceId, sourceId),
            or(
              inArray(cvParse.status, ['read', 'needs_name', 'parsed', 'unreadable', 'waiting', 'failed']),
              and(eq(cvParse.status, 'pending'), lt(cvParse.requestedAt, staleBefore)),
            ),
          ),
        )
        .returning({ sourceId: cvParse.sourceId });
      return rows.length > 0;
    },
    async waitingForModel(workspaceId, sourceId, at) {
      await tx
        .update(cvParse)
        .set({ requestedAt: at })
        .where(
          and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.sourceId, sourceId), eq(cvParse.status, 'pending')),
        );
    },
    async setLinks(workspaceId, sourceId, links) {
      await tx
        .update(cvParse)
        .set(links)
        .where(and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.sourceId, sourceId)));
    },
    async excerpts(workspaceId, sourceId) {
      const rows = await tx
        .select({ excerpt: item.excerpt })
        .from(item)
        .where(and(eq(item.workspaceId, workspaceId), eq(item.sourceId, sourceId)));
      return rows.map((r) => r.excerpt);
    },
    async retry(workspaceId, sourceId, at, staleBefore) {
      // Compare-and-set: of two retries at once, only one sees `failed` (or the stale request time), so one parse is queued.
      const [row] = await tx
        .update(cvParse)
        .set({ status: 'pending', requestedAt: at })
        .where(
          and(
            eq(cvParse.workspaceId, workspaceId),
            eq(cvParse.sourceId, sourceId),
            or(eq(cvParse.status, 'failed'), and(eq(cvParse.status, 'pending'), lt(cvParse.requestedAt, staleBefore))),
          ),
        )
        .returning({ candidateId: cvParse.candidateId });
      return row ?? null;
    },
    async newestPerCandidate(workspaceId, candidateIds) {
      if (!candidateIds.length) return [];
      const rows = await tx
        .selectDistinctOn([cvParse.candidateId], {
          candidateId: cvParse.candidateId,
          sourceId: cvParse.sourceId,
          // One primary key lookup each: joined, a read for a whole workspace's candidates scans every workspace's sources.
          fileId: sql<
            string | null
          >`(select cv.blob_file_id from ${source} as cv where cv.workspace_id = ${workspaceId} and cv.id = ${cvParse.sourceId})`,
          status: cvParse.status,
          requestedAt: cvParse.requestedAt,
          linksNotRead: cvParse.linksNotRead,
          linksQueued: cvParse.linksQueued,
        })
        .from(cvParse)
        .where(and(eq(cvParse.workspaceId, workspaceId), anyOf(cvParse.candidateId, candidateIds)))
        // Source ids are UUIDv7, so the greatest is the newest CV.
        .orderBy(cvParse.candidateId, desc(cvParse.sourceId));
      return rows;
    },
    async listForCandidate(workspaceId, candidateId) {
      return tx
        .select({
          sourceId: cvParse.sourceId,
          fileId: source.blobFileId,
          status: cvParse.status,
          addedAt: source.createdAt,
          requestedAt: cvParse.requestedAt,
          linksQueued: cvParse.linksQueued,
        })
        .from(cvParse)
        .innerJoin(source, and(eq(source.workspaceId, cvParse.workspaceId), eq(source.id, cvParse.sourceId)))
        .where(and(eq(cvParse.workspaceId, workspaceId), eq(cvParse.candidateId, candidateId)))
        .orderBy(desc(cvParse.sourceId));
    },
    async pendingReads(workspaceId, candidateIds, exceptSourceIds = []) {
      if (!candidateIds.length) return 0;
      const pending = (table: typeof repositoryRead | typeof documentRead | typeof linkRead) =>
        tx
          .select({ n: count() })
          .from(table)
          .where(
            and(
              eq(table.workspaceId, workspaceId),
              inArray(table.candidateId, candidateIds),
              eq(table.status, 'pending'),
              exceptSourceIds.length ? notInArray(table.sourceId, [...exceptSourceIds]) : undefined,
            ),
          );
      const counts = await Promise.all([pending(repositoryRead), pending(documentRead), pending(linkRead)]);
      return counts.reduce((sum, [row]) => sum + (row?.n ?? 0), 0);
    },
    async insertItems(items, notes) {
      if (items.length) await tx.insert(item).values(items);
      if (notes.length) await tx.insert(sourceNote).values(notes);
    },
    // Ids are UUIDv7, made in CV order in one parse, so they order the notes.
    notes: (workspaceId, sourceId) =>
      tx
        .select()
        .from(sourceNote)
        .where(and(eq(sourceNote.workspaceId, workspaceId), eq(sourceNote.sourceId, sourceId)))
        .orderBy(asc(sourceNote.id)),
  };
}
