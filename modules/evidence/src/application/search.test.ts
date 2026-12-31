import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import { contentWords, MAX_EVIDENCE_RESULTS, searchUseCases } from './search.ts';

// AIV-P1-162, AIV-P1-794: the evidence search's job-visibility filter, the card a hit opens and the words it looks for,
// with the store and authorisation faked; which text holds the words is PostgreSQL's (tests/integration evidence-search). Synthetic cast only (docs/00-product/personas.md).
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
    source: { label: 'llm-eval-harness', kind: 'repository' },
    competencies: linked ? [{ jobId: SAE, competencyId: 'c1', level: 4 }] : [],
  }) as unknown as EvidenceItemView;

const items = [itemOf('i-sara', 'p-sara'), itemOf('i-hessa', 'p-hessa'), itemOf('i-stranger', 'p-stranger')];
// What Sara's Senior AI Engineer profile shows: the mapping run's item citing i-sara's source, on a card.
let saraProfile = [{ ...itemOf('i-mapped', 'p-sara', true), sourceId: 's-i-sara' }, items[0]];
/** What the store was asked, and the items it finds, whatever the words. */
let asked: unknown[] = [];
let matching = ['i-sara'];
const store = {
  search: async (...args: unknown[]) => {
    asked.push(args);
    return items.filter((i) => matching.includes(i.id));
  },
  list: async (_w: string, { itemIds, candidateId }: { itemIds?: readonly string[]; candidateId?: string }) =>
    candidateId === 'p-sara' ? saraProfile : items.filter((i) => itemIds?.includes(i.id)),
} as unknown as EvidenceStore;

/** Hassan, a hiring owner granted only the Senior AI Engineer: the job resolver names each candidate's own job. */
function search(input: Partial<Parameters<ReturnType<typeof searchUseCases>['searchEvidence']>[1]> = {}) {
  const applied: Record<string, string> = { 'p-sara': SAE, 'p-hessa': QA };
  return searchUseCases({
    storeFor: () => store,
    candidateJob: async (_ctx, candidateId, jobId) => (applied[candidateId] === jobId ? { jobId } : null),
    authorize: async (_ctx, _action, resource) => {
      if (resource?.jobId !== SAE) throw new ForbiddenError();
    },
    names: async () => NAMES,
  }).searchEvidence(ctx, {
    query: 'evaluation harness',
    applications: [
      { candidateId: 'p-sara', jobId: SAE },
      { candidateId: 'p-hessa', jobId: QA },
    ],
    ...input,
  });
}

beforeEach(() => {
  asked = [];
  matching = ['i-sara'];
});

describe('Scenario Outline: Evidence results only from jobs the member can see', () => {
  // SAFETY: mutation check: removed `if (!visible) continue` in searchEvidence -> this test failed (i-hessa returned)
  it("keeps Sara's item on a granted job and drops Hessa's on an ungranted one and a candidate no job lists", async () => {
    matching = ['i-hessa', 'i-sara', 'i-stranger'];
    expect(await search()).toEqual([
      {
        itemId: 'i-sara',
        candidateId: 'p-sara',
        jobId: SAE,
        anchorItemId: 'i-mapped',
        label: 'llm-eval-harness',
        excerpt: 'i-sara excerpt',
        provenance: 'corroborated',
        sourceKind: 'repository',
      },
    ]);
    expect(asked).toEqual([['w1', ['p-sara', 'p-hessa'], 'evaluation harness']]);
  });

  it('asks nothing and finds nothing for a member whose jobs list no applicant', async () => {
    expect(await search({ applications: [] })).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('returns at most five', async () => {
    const many = Array.from({ length: 8 }, (_, n) => itemOf(`i-${n}`, 'p-sara'));
    items.push(...many);
    matching = many.map((i) => i.id);
    const found = await search();
    items.splice(-many.length);
    expect(found).toHaveLength(MAX_EVIDENCE_RESULTS);
  });
});

const anchor = async () => (await search())[0]?.anchorItemId;

describe("Scenario: The result opens the card the job's profile shows", () => {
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

describe('Scenario: Names are not searched', () => {
  it.each([
    ['Sara evaluation harness', 'evaluation harness'],
    ['harness by HESSA al mazrouei', 'harness by'],
    ['Sará', ''],
    ['llm-eval-harness, C++ & 40%', 'llm eval harness c 40'],
    ['Résumé تَقْيِيم', 'resume تقييم'],
    ['zzqxv<script>', 'zzqxv script'],
    ['   ', ''],
  ])('%j looks for %j', (query, words) => {
    expect(contentWords(query, NAMES)).toBe(words);
  });

  it('a name alone asks the store nothing', async () => {
    expect(await search({ query: 'Rana Malik' })).toEqual([]);
    expect(asked).toEqual([]);
  });
});
