import { AiUnavailable, BudgetExceeded } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import { indexEvidence, MAX_EVIDENCE_RESULTS, searchUseCases, type SearchPorts } from './search.ts';

// AIV-P1-162: the evidence search's job-visibility filter and the index job's text, with the store, search and
// authorisation faked. Synthetic cast only (docs/00-product/personas.md).
const ctx = { userId: 'u-hassan', workspaceId: 'w1', role: 'hiring_owner', tx: {} } as unknown as WorkspaceContext;
const SAE = 'j-sae';
const QA = 'j-qa';

const itemOf = (id: string, candidateId: string, label = 'llm-eval-harness') =>
  ({
    id,
    candidateId,
    excerpt: `${id} excerpt`,
    provenance: 'corroborated',
    source: { label },
  }) as EvidenceItemView;

const items = [itemOf('i-sara', 'p-sara'), itemOf('i-hessa', 'p-hessa'), itemOf('i-stranger', 'p-stranger')];
const store = {
  list: async (_w: string, { itemIds }: { itemIds?: readonly string[] }) =>
    items.filter((i) => itemIds?.includes(i.id)),
} as unknown as EvidenceStore;

/** Hassan, a hiring owner granted only the Senior AI Engineer: the job resolver names each candidate's own job. */
function search(searchSimilar: SearchPorts['searchSimilar'], granted = [SAE]) {
  const applied: Record<string, string> = { 'p-sara': SAE, 'p-hessa': QA };
  return searchUseCases({
    storeFor: () => store,
    candidateJob: async (_ctx, candidateId, jobId) => (applied[candidateId] === jobId ? { jobId } : null),
    authorize: async (_ctx, _action, resource) => {
      if (!resource || !granted.includes(resource.jobId)) throw new ForbiddenError();
    },
    ...(searchSimilar && { searchSimilar }),
  });
}

const input = {
  query: 'Sara evaluation harness',
  names: ['Sara Al Qahtani', 'Hessa Al Mazrouei'],
  applications: [
    { candidateId: 'p-sara', jobId: SAE },
    { candidateId: 'p-hessa', jobId: QA },
  ],
};

describe('Scenario Outline: Evidence results only from jobs the member can see', () => {
  // SAFETY: mutation check: removed `if (!visible) continue` in searchEvidence -> this test failed (i-hessa returned)
  it("keeps Sara's item on a granted job and drops Hessa's on an ungranted one and a candidate no job lists", async () => {
    const asked: unknown[] = [];
    const found = await search(async (...args) => {
      asked.push(args);
      return ['i-hessa', 'i-sara', 'i-sara', 'i-stranger'].map((ownerId) => ({ ownerId }));
    }).searchEvidence(ctx, input);
    expect(found).toEqual({
      status: 'found',
      hits: [
        {
          itemId: 'i-sara',
          candidateId: 'p-sara',
          jobId: SAE,
          label: 'llm-eval-harness',
          excerpt: 'i-sara excerpt',
          provenance: 'corroborated',
        },
      ],
    });
    // Over-fetched in this workspace's evidence, with the names to redact.
    expect(asked).toEqual([['w1', input.query, { ownerModule: 'evidence', limit: 20, names: input.names }]]);
  });

  it('embeds nothing and finds nothing for a member whose jobs list no applicant', async () => {
    let called = false;
    const found = await search(async () => ((called = true), [])).searchEvidence(ctx, { ...input, applications: [] });
    expect(found).toEqual({ status: 'found', hits: [] });
    expect(called).toBe(false);
  });

  it('returns at most five', async () => {
    const many = Array.from({ length: 8 }, (_, n) => itemOf(`i-${n}`, 'p-sara'));
    items.push(...many);
    const found = await search(async () => many.map((i) => ({ ownerId: i.id }))).searchEvidence(ctx, input);
    items.splice(-many.length);
    expect(found.status === 'found' && found.hits).toHaveLength(MAX_EVIDENCE_RESULTS);
  });
});

describe('Scenario Outline: Jobs and candidates still show when evidence search cannot run', () => {
  it.each([new AiUnavailable('search.embed', 'down'), new BudgetExceeded('search.embed', 'w1')])(
    'is unavailable, not an error, on %s',
    async (failure) => {
      const found = await search(async () => Promise.reject(failure)).searchEvidence(ctx, input);
      expect(found).toEqual({ status: 'unavailable' });
    },
  );

  it('is unavailable with no model, and any other failure still throws', async () => {
    expect(await search(undefined).searchEvidence(ctx, input)).toEqual({ status: 'unavailable' });
    await expect(search(async () => Promise.reject(new Error('db down'))).searchEvidence(ctx, input)).rejects.toThrow(
      'db down',
    );
  });
});

describe('indexEvidence', () => {
  it("indexes each item's source label and excerpt under its own candidate's identifiers, and skips one with no person", async () => {
    const sent: unknown[] = [];
    const identifiers = { names: ['Sara Al Qahtani'], emails: ['sara.alqahtani@example.com'], phones: [] };
    const indexed = await indexEvidence(
      {
        storeFor: () => store,
        identifiers: async (_tx, _w, candidateId) => (candidateId === 'p-sara' ? identifiers : undefined),
        indexDocument: async (...args) => void sent.push(args),
      },
      {} as Tx,
      'w1',
      ['i-sara', 'i-stranger'],
    );
    expect(indexed).toBe(1);
    expect(sent).toEqual([['w1', 'evidence', 'i-sara', 'llm-eval-harness\ni-sara excerpt', identifiers]]);
  });
});
