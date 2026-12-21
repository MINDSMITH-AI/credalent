import { AiUnavailable, BudgetExceeded } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import { indexEvidence, matchesAllTerms, MAX_EVIDENCE_RESULTS, searchUseCases, type EvidenceSearch } from './search.ts';

// AIV-P1-162: the evidence search's job-visibility filter, the card a hit opens and the index job's text, with the
// store, search and authorisation faked. Synthetic cast only (docs/00-product/personas.md).
const ctx = { userId: 'u-hassan', workspaceId: 'w1', role: 'hiring_owner', tx: {} } as unknown as WorkspaceContext;
const SAE = 'j-sae';
const QA = 'j-qa';
const NAMES = ['Sara Al Qahtani', 'Hessa Al Mazrouei', 'Rana Malik'];

const itemOf = (id: string, candidateId: string, linked = false) =>
  ({
    id,
    candidateId,
    sourceId: `s-${id}`,
    excerpt: `${id} excerpt`,
    provenance: 'corroborated',
    source: { label: 'llm-eval-harness' },
    competencies: linked ? [{ jobId: SAE, competencyId: 'c1', level: 4 }] : [],
  }) as unknown as EvidenceItemView;

const items = [itemOf('i-sara', 'p-sara'), itemOf('i-hessa', 'p-hessa'), itemOf('i-stranger', 'p-stranger')];
// What Sara's Senior AI Engineer profile shows: the mapping run's item citing i-sara's source, on a card.
let saraProfile = [{ ...itemOf('i-mapped', 'p-sara', true), sourceId: 's-i-sara' }, items[0]];
const store = {
  list: async (_w: string, { itemIds, candidateId }: { itemIds?: readonly string[]; candidateId?: string }) =>
    candidateId === 'p-sara' ? saraProfile : items.filter((i) => itemIds?.includes(i.id)),
} as unknown as EvidenceStore;

/** Hassan, a hiring owner granted only the Senior AI Engineer: the job resolver names each candidate's own job. */
function search(searchSimilar?: EvidenceSearch['searchSimilar'], granted = [SAE]) {
  const applied: Record<string, string> = { 'p-sara': SAE, 'p-hessa': QA };
  return searchUseCases({
    storeFor: () => store,
    candidateJob: async (_ctx, candidateId, jobId) => (applied[candidateId] === jobId ? { jobId } : null),
    authorize: async (_ctx, _action, resource) => {
      if (!resource || !granted.includes(resource.jobId)) throw new ForbiddenError();
    },
    ...(searchSimilar && { search: { searchSimilar, names: async () => NAMES } }),
  });
}

const input = {
  query: 'evaluation harness',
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
          anchorItemId: 'i-mapped',
          label: 'llm-eval-harness',
          excerpt: 'i-sara excerpt',
          provenance: 'corroborated',
        },
      ],
    });
    // Over-fetched in this workspace's evidence, redacting every name in the workspace, not only the member's.
    expect(asked).toEqual([['w1', input.query, { ownerModule: 'evidence', limit: 20, names: NAMES }]]);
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

/** The card the one hit, Sara's i-sara, opens. */
const anchor = async () => {
  const found = await search(async () => [{ ownerId: 'i-sara' }]).searchEvidence(ctx, input);
  return found.status === 'found' ? found.hits[0]?.anchorItemId : 'unavailable';
};

describe("Scenario: Find evidence by meaning: the result opens the card the job's profile shows", () => {
  it('the hit itself when it is on a card, else the mapping run item from its source, else none', async () => {
    const before = saraProfile;
    try {
      saraProfile = [itemOf('i-mapped', 'p-sara', true), itemOf('i-sara', 'p-sara', true)];
      expect(await anchor()).toBe('i-sara');
      saraProfile = [{ ...itemOf('i-mapped', 'p-sara', true), sourceId: 's-i-sara' }];
      expect(await anchor()).toBe('i-mapped');
      saraProfile = [itemOf('i-other', 'p-sara', true), itemOf('i-sara', 'p-sara')];
      expect(await anchor()).toBeNull();
    } finally {
      saraProfile = before;
    }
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
  // SAFETY: mutation check: indexed inside the `read` callback -> this test failed (a connection held while it embeds, AIV-P1-552)
  it("indexes each item's source label and excerpt under its own candidate's identifiers with no transaction open, and skips one with no person", async () => {
    const sent: unknown[] = [];
    let open = false;
    const identifiers = { names: ['Sara Al Qahtani'], emails: ['sara.alqahtani@example.com'], phones: [] };
    const indexed = await indexEvidence(
      {
        storeFor: () => store,
        identifiers: async (_tx, _w, candidateId) => (candidateId === 'p-sara' ? identifiers : undefined),
        holdItem: async (_tx, _w, id) => id !== 'i-gone',
        indexDocument: async (w, m, id, text, ids, guard) => {
          expect(open).toBe(false);
          sent.push([w, m, id, text, ids]);
          return guard({} as Tx);
        },
      },
      async (work) => {
        open = true;
        try {
          return await work({} as Tx);
        } finally {
          open = false;
        }
      },
      'w1',
      ['i-sara', 'i-stranger'],
    );
    expect(indexed).toBe(1);
    expect(sent).toEqual([['w1', 'evidence', 'i-sara', 'llm-eval-harness\ni-sara excerpt', identifiers]]);
  });

  it('passes a check for each item and does not count one deleted meanwhile (AIV-P1-575)', async () => {
    const identifiers = { names: ['Sara Al Qahtani'], emails: [], phones: [] };
    const indexed = await indexEvidence(
      {
        storeFor: () => ({ list: async () => [items[0], itemOf('i-gone', 'p-sara')] }) as unknown as EvidenceStore,
        identifiers: async () => identifiers,
        holdItem: async (_tx, _w, id) => id !== 'i-gone',
        indexDocument: async (_w, _m, _id, _text, _ids, guard) => guard({} as Tx),
      },
      (work) => work({} as Tx),
      'w1',
      ['i-sara', 'i-gone'],
    );
    expect(indexed).toBe(1);
  });
});

describe('Scenario: A nonsense query finds nothing; every query word must match (AIV-P1-494)', () => {
  it.each([
    ['evaluation harness', 'llm-eval-harness authored 412 of 460 commits', true],
    ['commits of the harness', 'llm-eval-harness authored 412 of 460 commits', true],
    ['Sara evaluation harness', 'llm-eval-harness authored 412 of 460 commits', true],
    ['Sara', 'llm-eval-harness authored 412 of 460 commits', false],
    ['harnesses', 'llm-eval-harness', true],
    ['Postgres', 'Led the Postgres migration', true],
    ['zzqxv<script>', 'llm-eval-harness authored 412 of 460 commits', false],
    ['harness postgres', 'llm-eval-harness', false],
    ['ai', 'built an air filter', false],
    ['   ', 'anything', false],
  ])('%j in %j: %s', (query, text, expected) => {
    expect(matchesAllTerms(query, text, ['Sara Al Qahtani'])).toBe(expected);
  });

  // SAFETY: mutation check: removed the matchesAllTerms test in searchEvidence -> this test failed (the unrelated item returned)
  it('drops a nearest-vector hit that shares no word with the query', async () => {
    const found = await search(async () => [{ ownerId: 'i-sara' }]).searchEvidence(ctx, { ...input, query: 'zzqxv' });
    expect(found).toEqual({ status: 'found', hits: [] });
  });
});
