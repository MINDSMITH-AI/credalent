import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import { MAX_EVIDENCE_RESULTS, searchUseCases } from './search.ts';

// AIV-P1-162, AIV-P1-794: the evidence search's job-visibility filter and the card a hit opens, with the store and
// authorisation faked; which text holds the words, and which words are names, is PostgreSQL's (tests/integration
// evidence-search). Synthetic cast only (docs/00-product/personas.md).
const SAE = 'j-sae';
const QA = 'j-qa';
const PEOPLE = [
  { id: 'p-sara', displayName: 'Sara Al Qahtani' },
  { id: 'p-hessa', displayName: 'Hessa Al Mazrouei' },
];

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

/** A member who may view the Senior AI Engineer only: the job resolver names each candidate's own job. */
function search(
  input: Partial<Parameters<ReturnType<typeof searchUseCases>['searchEvidence']>[1]> = {},
  role: Role = 'recruiter',
) {
  const ctx = { userId: 'u1', workspaceId: 'w1', role, tx: {} } as unknown as WorkspaceContext;
  const applied: Record<string, string> = { 'p-sara': SAE, 'p-hessa': QA };
  return searchUseCases({
    storeFor: () => store,
    candidateJob: async (_ctx, candidateId, jobId) => (applied[candidateId] === jobId ? { jobId } : null),
    authorize: async (_ctx, _action, resource) => {
      if (resource?.jobId !== SAE) throw new ForbiddenError();
    },
    namedPeople: async () => PEOPLE,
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
    expect(asked).toEqual([
      [
        'w1',
        {
          candidateIds: ['p-sara', 'p-hessa'],
          query: 'evaluation harness',
          names: ['Sara Al Qahtani', 'Hessa Al Mazrouei'],
          linkedTo: null,
        },
      ],
    ]);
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

describe('Scenario: A hiring owner finds only what is linked to the job', () => {
  it('an item not linked to the job is dropped before the cut to five, a linked one is kept', async () => {
    const before = saraProfile;
    const raw = Array.from({ length: 6 }, (_, n) => itemOf(`i-raw-${n}`, 'p-sara'));
    const card = itemOf('i-card', 'p-sara', true);
    items.push(...raw, card);
    matching = [...raw, card].map((i) => i.id);
    saraProfile = [...raw, card];
    try {
      expect(await search({}, 'hiring_owner')).toMatchObject([{ itemId: 'i-card', anchorItemId: 'i-card' }]);
      expect(asked).toMatchObject([['w1', { linkedTo: [SAE, QA] }]]);
    } finally {
      items.splice(-7);
      saraProfile = before;
    }
  });

  // SAFETY: mutation check: the `lines.has` test removed from searchEvidence -> this test failed (one line filled all five)
  // SAFETY: mutation check: provenance left out of `line` -> this test failed (the claim hidden behind the backed copy)
  it('a line stored for each of six competencies is one result for each provenance, and leaves room for the next line', async () => {
    const before = saraProfile;
    const copies = Array.from({ length: 6 }, (_, n) => ({
      ...itemOf(`i-copy-${n}`, 'p-sara', true),
      sourceId: 's-cv',
      excerpt: 'Led the migration.',
      // Settled per competency: a claim for the last three.
      provenance: n < 3 ? ('corroborated' as const) : ('claim' as const),
    }));
    const other = { ...itemOf('i-other-line', 'p-sara', true), sourceId: 's-cv' };
    items.push(...copies, other);
    matching = [...copies, other].map((i) => i.id);
    saraProfile = [...copies, other];
    try {
      expect((await search({}, 'hiring_owner')).map((h) => [h.itemId, h.provenance])).toEqual([
        ['i-copy-0', 'corroborated'],
        ['i-copy-3', 'claim'],
        ['i-other-line', 'corroborated'],
      ]);
    } finally {
      items.splice(-7);
      saraProfile = before;
    }
  });

  it('looks at each of the candidate’s jobs: one refused job does not hide what another shows', async () => {
    const applications = [QA, SAE].map((jobId) => ({ candidateId: 'p-sara', jobId }));
    expect(await search({ applications })).toMatchObject([{ itemId: 'i-sara', jobId: SAE }]);
  });
});

describe('Scenario: An applicant not named yet is not searched', () => {
  it('asks nothing for a candidate who is not among the named people', async () => {
    expect(await search({ applications: [{ candidateId: 'p-rana', jobId: SAE }] })).toEqual([]);
    expect(asked).toEqual([]);
  });
});
