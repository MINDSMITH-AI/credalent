// Workspace-scoped embeddings in pgvector (AIV-P0-030): the owning module keeps the text; search.chunk keeps each
// chunk's hash, offsets and vector. Callers authorise the workspace first; RLS keeps every query inside it.
// Every text and query is redacted here before it is embedded (ADR-006 point 7, AIV-P1-162), as generateStructured does.
import { createHash } from 'node:crypto';
import type { Db, Tx } from '@credalent/db';
import { anyOf } from '@credalent/db/any-of';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withWorkspace } from '@credalent/db/with-workspace';
import { and, cosineDistance, eq, lt, sql } from 'drizzle-orm';
import type { AiClient } from './client.ts';
import { redactSources, type Identifiers } from './identifiers.ts';
import { chunk } from './infrastructure/schema.ts';

// shortcut: tokens estimated as characters / 4 (no tokenizer installed); 2,000 characters stays far under the model's
// 8,191-token input even for scripts near one token per character. Use a real tokenizer if chunk quality needs it.
export const CHUNK_CHARS = 2000;
export const OVERLAP_CHARS = 200;

export type Chunk = { index: number; start: number; end: number; text: string; hash: string };

/** Fixed windows of CHUNK_CHARS that overlap by OVERLAP_CHARS, each with the sha256 of its text. */
export function chunkText(text: string): Chunk[] {
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += CHUNK_CHARS - OVERLAP_CHARS) {
    const end = Math.min(start + CHUNK_CHARS, text.length);
    const part = text.slice(start, end);
    chunks.push({
      index: chunks.length,
      start,
      end,
      text: part,
      hash: createHash('sha256').update(part).digest('hex'),
    });
    if (end === text.length) break;
  }
  return chunks;
}

/** Offsets are into the redacted text that was embedded, not the owner's own text. */
export type SearchHit = { ownerModule: string; ownerId: string; chunkIndex: number; start: number; end: number };

/** The most chunks one search returns (AIV-P1-162): a caller's `limit` is clamped to 1..MAX_HITS. */
const MAX_HITS = 20;
export const searchLimit = (limit: number) => Math.min(MAX_HITS, Math.max(1, Math.trunc(limit) || 1));

/**
 * A chunk further than this in cosine distance from the query is no match, so "zzzz" finds nothing rather than the
 * nearest of unrelated work (AIV-P1-162).
 */
// shortcut: one fixed cut-off (cosine similarity 0.25), set by judgement, not measured on text-embedding-3-large; tune it
// from the live smoke test or pilot queries if relevant evidence is missed or noise is shown.
export const MAX_DISTANCE = 0.75;

/**
 * The query as it is embedded: `names` (the people it may name) become `[CANDIDATE]`, and every email and phone a
 * numbered placeholder, whoever's they are.
 */
export const redactedQuery = (query: string, names: readonly string[]) =>
  redactSources([{ id: 'query', kind: 'document', text: query }], { names, emails: [], phones: [] }, false).sources[0]
    ?.text ?? '';

// The repository's workspace filter, under RLS (two layers, ADR-005).
const ofOwner = (workspaceId: string, ownerModule: string, ownerId: string) =>
  and(eq(chunk.workspaceId, workspaceId), eq(chunk.ownerModule, ownerModule), eq(chunk.ownerId, ownerId));

/** Deletes every vector a module owns in the workspace, in the caller's workspace-scoped transaction (a purge). */
export async function removeModuleVectors(tx: Tx, workspaceId: string, ownerModule: string): Promise<void> {
  await tx.delete(chunk).where(and(eq(chunk.workspaceId, workspaceId), eq(chunk.ownerModule, ownerModule)));
}

/** Every owner id this module holds vectors for, in the caller's workspace-scoped transaction (the orphan clean-up). */
export async function ownerIdsInTx(tx: Tx, workspaceId: string, ownerModule: string): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ ownerId: chunk.ownerId })
    .from(chunk)
    .where(and(eq(chunk.workspaceId, workspaceId), eq(chunk.ownerModule, ownerModule)));
  return rows.map((r) => r.ownerId);
}

/** Deletes the vectors of these owners, in the caller's workspace-scoped transaction (erasure, AIV-P1-405). */
export async function removeOwnersInTx(
  tx: Tx,
  workspaceId: string,
  ownerModule: string,
  ownerIds: string[],
): Promise<number> {
  if (!ownerIds.length) return 0;
  const removed = await tx
    .delete(chunk)
    .where(and(eq(chunk.workspaceId, workspaceId), eq(chunk.ownerModule, ownerModule), anyOf(chunk.ownerId, ownerIds)))
    .returning({ id: chunk.id });
  return removed.length;
}

export function createSearchIndex({ db, ai, now }: { db: Db; ai: Pick<AiClient, 'embed'>; now: () => Date }) {
  const embed = async (workspaceId: string, value: string) =>
    (await ai.embed({ task: 'search.embed', workspaceId, value })).embedding;

  return {
    /**
     * Redacts the candidate's `identifiers` (as strictly as a CV: their name, every email, phone and protected trait),
     * then chunks, embeds and replaces the owner's vectors. A chunk whose hash the owner already has reuses its vector.
     * Every embed runs before the write, so a failure (AiUnavailable) changes nothing and the caller retries later.
     * `guard` runs first in the write transaction, on it: the owner locks its record there, and when it returns false
     * (the record is gone, AIV-P1-575) nothing is written. The owner's module reads its own tables, never this package.
     */
    async indexDocument(
      workspaceId: string,
      ownerModule: string,
      ownerId: string,
      text: string,
      identifiers: Identifiers,
      guard?: (tx: Tx) => Promise<boolean>,
    ): Promise<boolean> {
      const [redacted] = redactSources([{ id: ownerId, kind: 'cv', text }], identifiers, false).sources;
      const chunks = chunkText(redacted?.text ?? '');
      const known = new Map(
        (
          await withWorkspace(db, workspaceId, (tx) =>
            tx
              .select({ hash: chunk.textHash, embedding: chunk.embedding })
              .from(chunk)
              .where(ofOwner(workspaceId, ownerModule, ownerId)),
          )
        ).map((row) => [row.hash, row.embedding]),
      );
      const rows: (typeof chunk.$inferInsert)[] = [];
      for (const c of chunks) {
        const embedding = known.get(c.hash) ?? (await embed(workspaceId, c.text));
        known.set(c.hash, embedding);
        rows.push({
          id: uuidv7(now().getTime()),
          workspaceId,
          ownerModule,
          ownerId,
          chunkIndex: c.index,
          startOffset: c.start,
          endOffset: c.end,
          textHash: c.hash,
          embedding,
          createdAt: now(),
        });
      }
      // Two concurrent indexings of one owner: the later insert hits chunk_owner_index and throws, so its caller
      // (a queue handler) retries it after the first commits.
      return withWorkspace(db, workspaceId, async (tx) => {
        if (guard && !(await guard(tx))) return false;
        await tx.delete(chunk).where(ofOwner(workspaceId, ownerModule, ownerId));
        if (rows.length) await tx.insert(chunk).values(rows);
        return true;
      });
    },

    /**
     * The chunks nearest in meaning to `query` within MAX_DISTANCE, nearest first, from this workspace only; at most
     * `limit`, clamped to 1..MAX_HITS. The query is redacted first (`redactedQuery`, with `names`).
     */
    async searchSimilar(
      workspaceId: string,
      query: string,
      { ownerModule, limit = 10, names = [] }: { ownerModule?: string; limit?: number; names?: readonly string[] } = {},
    ): Promise<SearchHit[]> {
      const embedding = await embed(workspaceId, redactedQuery(query, names));
      return withWorkspace(db, workspaceId, async (tx) => {
        // The HNSW scan finds neighbours across every workspace before RLS filters them; iterating keeps it going
        // until `limit` rows of this workspace are found, still nearest first (pgvector 0.8).
        // shortcut: no test reaches the HNSW path (a few rows plan a sequential scan); add one with enable_seqscan off
        // when search ranks real volumes. The MAX_DISTANCE filter then makes a query with no match ("zzzz") walk the scan to
        // hnsw.max_scan_tuples; filter a materialized nearest-first CTE instead if that shows in latency.
        await tx.execute(sql`select set_config('hnsw.iterative_scan', 'strict_order', true)`);
        return tx
          .select({
            ownerModule: chunk.ownerModule,
            ownerId: chunk.ownerId,
            chunkIndex: chunk.chunkIndex,
            start: chunk.startOffset,
            end: chunk.endOffset,
          })
          .from(chunk)
          .where(
            and(
              eq(chunk.workspaceId, workspaceId),
              ownerModule ? eq(chunk.ownerModule, ownerModule) : undefined,
              lt(cosineDistance(chunk.embedding, embedding), MAX_DISTANCE),
            ),
          )
          .orderBy(cosineDistance(chunk.embedding, embedding))
          .limit(searchLimit(limit));
      });
    },
  };
}
