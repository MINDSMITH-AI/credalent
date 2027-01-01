import { describe, expect, it } from 'vitest';
import {
  balanced,
  blankCompetency,
  changeRow,
  excerptOf,
  redraftChange,
  isSuggestion,
  morePackCompetencies,
  packCompetencies,
  parseRubric,
  balanceProposal,
  rowError,
  rowErrors,
  rubricJson,
  starterCompetencies,
  skillsJson,
  placeSkills,
  descriptionMarks,
  tagsFor,
  unusedLines,
  toDetectedIndustry,
  toDraftCompetency,
  visibleRows,
  weightsTotal,
  withPack,
  type DraftRow,
  summaryOf,
  type SkillTag,
  keptDraftSchema,
  type KeptDraft,
} from './draft.ts';
import { factsToValues } from './jobFacts.ts';
import { DESCRIPTION_MAX } from './jobNew.ts';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';

const description =
  'You will ship and run LLM assistants that real merchants use. You keep latency, cost per request and incidents in check.';

describe('excerptOf', () => {
  it('is the sentence holding the quote, with the quote offsets inside it', () => {
    const quote = 'latency, cost per request';
    const start = description.indexOf(quote);
    const excerpt = excerptOf(description, start, start + quote.length);
    expect(excerpt.text).toBe('You keep latency, cost per request and incidents in check.');
    expect(excerpt.text.slice(excerpt.start, excerpt.end)).toBe(quote);
  });

  it('is the list line in a bulleted description', () => {
    const list = 'Needs:\n- Python services in production\n- Eval sets';
    const start = list.indexOf('Python');
    const excerpt = excerptOf(list, start, start + 6);
    // AIV-P1-484: the list marker is layout, not the author's words, and the next item is not part of this one.
    expect(excerpt.text).toBe('Python services in production');
    expect(excerpt.text.slice(excerpt.start, excerpt.end)).toBe('Python');
  });

  // SAFETY: mutation check: the LIST_ITEM strip removed -> this test failed (the excerpt began "- ")
  it.each(['-', '*', '•', '1.'])('does not start with the list marker "%s"', (marker) => {
    const list = `${marker} Own the payments roadmap\n${marker} Lead the team`;
    const excerpt = excerptOf(list, list.indexOf('payments'), list.indexOf('payments') + 8);
    expect(excerpt.text).toBe('Own the payments roadmap');
    expect(excerpt.text.slice(excerpt.start, excerpt.end)).toBe('payments');
  });

  it('spans every sentence a quote crosses', () => {
    const start = description.indexOf('merchants');
    const end = description.indexOf('latency') + 'latency'.length;
    expect(excerptOf(description, start, end).text).toBe(description);
  });
});

const redraftRow = (name: string, text: string, origin: DraftRow['origin'] = 'from_description') =>
  ({ name, origin, excerpts: [{ text, start: 0, end: text.length }] }) as DraftRow;

describe('redraftChange', () => {
  it('says how many there are now and were, and names what was added, removed and renamed', () => {
    const before = [
      redraftRow('Reliability', 'A'),
      redraftRow('SLOs', 'B'),
      redraftRow('Hiring', 'C'),
      redraftRow('Suggested', 'D', 'suggested_by_aivera'),
    ];
    const after = [
      redraftRow('Reliability and incident response', 'A'),
      redraftRow('Roadmap', 'E'),
      redraftRow('Hiring', 'C'),
    ];
    expect(redraftChange(before, after)).toEqual({
      was: 3,
      now: 3,
      added: ['Roadmap'],
      removed: ['SLOs'],
      renamed: [{ from: 'Reliability', to: 'Reliability and incident response' }],
    });
  });

  it('is null when the same competencies come back', () => {
    expect(redraftChange([redraftRow('Hiring', 'C')], [redraftRow('Hiring', 'C')])).toBeNull();
  });
});

describe('toDraftCompetency', () => {
  it('keeps the scoring guide fields and turns each citation into an excerpt', () => {
    const start = description.indexOf('ship and run');
    const drafted = toDraftCompetency(description, {
      name: 'LLM systems in production',
      evidenceExpected: 'A shipped assistant',
      weightPercent: 25,
      levelNeeded: 4,
      type: 'mandatory',
      origin: 'from_description',
      citations: [{ sourceId: 'description', quote: 'ship and run', start, end: start + 12 }],
    });
    expect(drafted).toEqual({
      name: 'LLM systems in production',
      evidenceExpected: 'A shipped assistant',
      weightPercent: 25,
      levelNeeded: 4,
      type: 'mandatory',
      origin: 'from_description',
      why: null,
      excerpts: [{ text: 'You will ship and run LLM assistants that real merchants use.', start: 9, end: 21 }],
      pack: null,
    });
  });

  it('keeps a suggestion its origin and its why (AIV-P1-009)', () => {
    const start = description.indexOf('real merchants');
    const suggested = toDraftCompetency(description, {
      name: 'Product judgement',
      evidenceExpected: 'Product decisions',
      weightPercent: 15,
      levelNeeded: 3,
      type: 'desirable',
      origin: 'suggested_by_aivera',
      why: 'Merchants use it, but the description asks for no product judgement.',
      citations: [{ sourceId: 'description', quote: 'real merchants', start, end: start + 14 }],
    });
    expect(suggested).toMatchObject({
      origin: 'suggested_by_aivera',
      why: 'Merchants use it, but the description asks for no product judgement.',
    });
  });
});
const row = (id: string, change: Partial<DraftRow> = {}): DraftRow => ({
  ...blankCompetency(),
  name: 'Cost and reliability',
  id,
  removed: false,
  ...change,
});

describe('Saving the scoring guide (AIV-P1-010)', () => {
  // SAFETY: mutation check: rowErrors skipped the name check -> this test failed (a nameless row could be saved)
  it('names each kept row to fix: no name, or a weight that is not a whole percent from 1 to 100', () => {
    const rows = [
      row('a'),
      row('b', { name: '  ' }),
      row('c', { weightPercent: 0 }),
      row('d', { weightPercent: 12.5, name: '' }),
      row('e', { name: '', removed: true }),
    ];
    expect(rowErrors(rows)).toEqual({ b: { name: true }, c: { weight: true }, d: { name: true, weight: true } });
  });

  it('posts the kept rows only, with their origin, and the server reads back the same competencies', () => {
    const rows = [row('a', { origin: 'suggested_by_aivera', why: 'Why.' }), row('b', { removed: true })];
    expect(parseRubric(rubricJson(rows))).toEqual([
      {
        name: 'Cost and reliability',
        evidenceExpected: '',
        weightPercent: 10,
        levelNeeded: 3,
        type: 'mandatory',
        origin: 'suggested_by_aivera',
        packKey: null,
        packVersion: null,
      },
    ]);
    expect(parseRubric(rubricJson([row('b', { removed: true })]))).toBeNull();
  });
});

describe('starterCompetencies', () => {
  it("is the job type's four starters, weights totalling 100, and nothing before a job type is chosen", () => {
    const starters = starterCompetencies(CATALOGUE_V1, 'ai_llm_engineering');
    expect(starters.map((c) => c.name)).toEqual([
      'LLM systems in production',
      'Retrieval and evaluation',
      'Python service engineering',
      'Cost and reliability',
    ]);
    expect(starters.reduce((sum, c) => sum + c.weightPercent, 0)).toBe(100);
    expect(starterCompetencies(CATALOGUE_V1, '')).toEqual([]);
  });

  it("is the job type's default competencies with their weight, level, type and expected evidence (AIV-P1-683)", () => {
    const catalogue = {
      ...CATALOGUE_V1,
      competencies: [
        {
          key: 'rag',
          name: 'Retrieval and evaluation',
          meaning: 'm',
          evidence: 'Retrieval pipelines with their evaluation results.',
          levels: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' },
          indicators: [],
          negativeIndicators: [],
          state: 'published' as const,
        },
      ],
      jobTypes: CATALOGUE_V1.jobTypes.map((t) =>
        t.key === 'ai_llm_engineering'
          ? {
              ...t,
              defaults: [
                { competency: 'rag', weightPercent: 70, levelNeeded: 4, type: 'mandatory' as const },
                { competency: 'gone_key', weightPercent: 30, levelNeeded: 2, type: 'desirable' as const },
              ],
            }
          : t,
      ),
    };
    const rows = starterCompetencies(catalogue, 'ai_llm_engineering');
    expect(
      rows.map(({ name, evidenceExpected, weightPercent, levelNeeded, type }) => [
        name,
        evidenceExpected,
        weightPercent,
        levelNeeded,
        type,
      ]),
    ).toEqual([
      ['Retrieval and evaluation', 'Retrieval pipelines with their evaluation results.', 70, 4, 'mandatory'],
      ['gone_key', '', 30, 2, 'desirable'],
    ]);
    // Nothing is approved here: every row is the recruiter's own to edit.
    expect(rows.every((r) => r.origin === 'added_by_recruiter')).toBe(true);
  });

  // SAFETY: mutation check: starterRow took d.type even for a regional hint name -> this test failed (mandatory)
  it('keeps a default named like a regional hint desirable, never mandatory (ADR-013 point 11)', () => {
    const hint = CATALOGUE_V1.packs.flatMap((p) => p.hints)[0]?.name ?? '';
    expect(hint).not.toBe('');
    const catalogue = {
      ...CATALOGUE_V1,
      competencies: [
        {
          key: 'hint_named',
          name: hint,
          meaning: 'm',
          evidence: 'e',
          levels: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' },
          indicators: [],
          negativeIndicators: [],
          state: 'published' as const,
        },
      ],
      jobTypes: CATALOGUE_V1.jobTypes.map((t) =>
        t.key === 'sales'
          ? {
              ...t,
              defaults: [{ competency: 'hint_named', weightPercent: 100, levelNeeded: 3, type: 'mandatory' as const }],
            }
          : t,
      ),
    };
    expect(starterCompetencies(catalogue, 'sales').map((r) => r.type)).toEqual(['desirable']);
  });
});

// Feature: Suggest an industry's competencies in Add a job (AIV-P1-064). Synthetic job text only.
const PAYMENTS = 'You will build the card acquiring platform that settles merchant payments across the Gulf.';
const names = (list: readonly { name: string }[]) => list.map((c) => c.name);
const ids = (list: ReturnType<typeof packCompetencies>): DraftRow[] =>
  list.map((c, i) => ({ ...c, id: `p${i}`, removed: false }));
const byName = (list: readonly DraftRow[], name: string) => {
  const found = list.find((c) => c.name === name);
  if (!found) throw new Error(`no row ${name}`);
  return found;
};

describe("Scenario: The pack's core competencies are suggested", () => {
  const pack = packCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering');

  it('suggests the four core competencies only, each desirable, from the pack at its version', () => {
    expect(names(pack)).toEqual([
      'Idempotent payment APIs and retries',
      'Ledger and double-entry accounting',
      'Reconciliation and settlement',
      'PCI DSS scope reduction and tokenisation',
    ]);
    for (const c of pack) {
      expect(c).toMatchObject({
        type: 'desirable',
        origin: 'domain_pack',
        pack: { key: 'payments_fintech', version: 1 },
      });
    }
  });

  it('offers the rest of the pack under "More from this pack", minus any already in the rows', () => {
    const more = names(
      morePackCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering', [
        { name: '3-d secure and SCA flows' },
      ]),
    );
    expect(more).not.toContain('3-D Secure and SCA flows');
    expect(more).toContain('Fraud and risk signals');
    expect(more).not.toContain('Ledger and double-entry accounting');
  });

  it('shows the detected industry with its cited sentence, and no industry when detection is none or failed', () => {
    const text = `We are a Gulf payments company. ${PAYMENTS}`;
    const start = text.indexOf('card acquiring');
    const detection = {
      domain: 'payments_fintech' as const,
      citations: [{ sourceId: 'description', quote: 'card acquiring', start, end: start + 14 }],
      regions: [{ region: 'uae' as const, citations: [] }],
    };
    expect(toDetectedIndustry(text, detection)).toEqual({
      industry: { key: 'payments_fintech', excerpts: [{ text: PAYMENTS, start: 19, end: 33 }] },
    });
    expect(toDetectedIndustry(text, { domain: 'none', citations: [], regions: [] })).toEqual({ industry: null });
    expect(toDetectedIndustry(text, null)).toEqual({ industry: null });
  });

  it('every pack competency passes the scoring guide the server reads', () => {
    for (const key of ['payments_fintech', 'healthcare', 'telecom'] as const) {
      const rows = ids(packCompetencies(CATALOGUE_V1, key, 'software_engineering'));
      expect(parseRubric(rubricJson(rows))).toHaveLength(rows.length);
    }
  });
});

describe('Scenario: I decide what stays', () => {
  it('posts a kept pack competency with origin domain_pack, its pack and the catalogue version; a removed one not', () => {
    const pack = ids(packCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering'));
    const rows = [
      byName(pack, 'Idempotent payment APIs and retries'),
      { ...byName(pack, 'Reconciliation and settlement'), removed: true },
    ];
    expect(parseRubric(rubricJson(rows))).toEqual([
      expect.objectContaining({
        name: 'Idempotent payment APIs and retries',
        origin: 'domain_pack',
        packKey: 'payments_fintech',
        packVersion: 1,
      }),
    ]);
  });

  // The jobs module checks the pack and version against the published catalogue (job.test.ts); here only their shape.
  it('the server refuses a pack key that is not a catalogue key, or a version below 1', () => {
    const competency = { name: 'Ledger', evidenceExpected: '', weightPercent: 10, levelNeeded: 3, type: 'desirable' };
    const post = (extra: object) => parseRubric(JSON.stringify([{ ...competency, origin: 'domain_pack', ...extra }]));
    expect(post({ packKey: 'Payments fintech', packVersion: 1 })).toBeNull();
    expect(post({ packKey: 'payments_fintech', packVersion: 0 })).toBeNull();
    expect(post({ packKey: 'payments_fintech', packVersion: 1 })).toHaveLength(1);
  });
});

describe('Scenario: Wrong industry', () => {
  const drafted = row('d', { name: 'Card acquiring platform', origin: 'from_description' });
  const payments = ids(packCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering'));

  // AIV-P1-482 "Switching industry keeps what I added".
  it('a new pack replaces the old suggestions not added; one the recruiter added stays, and no industry keeps it', () => {
    const [added, ...offered] = payments;
    const rows = [drafted, ...(added ? [added] : []), ...offered.map((r) => ({ ...r, removed: true }))];
    const ecommerce = ids(packCompetencies(CATALOGUE_V1, 'ecommerce_marketplaces', 'software_engineering'));
    const swapped = withPack(rows, ecommerce);
    expect(swapped.slice(0, 2)).toEqual([drafted, added]);
    expect(swapped.slice(2)).toEqual(ecommerce);
    expect(withPack(rows, [])).toEqual([drafted, added]);
  });
});

describe('Scenario: No duplicates with the description or AIV-P1-009', () => {
  it('a pack competency the description already asks for appears once, as drafted', () => {
    const drafted = row('d', { name: 'PCI DSS scope reduction and tokenisation ', origin: 'from_description' });
    const rows = withPack([drafted], ids(packCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering')));
    expect(rows.filter((r) => /PCI DSS/.test(r.name))).toEqual([drafted]);
    expect(rows).toHaveLength(4);
  });

  it('hides the generic industry suggestion while a pack applies, and brings it back without one', () => {
    const generic = row('g', { name: 'Banking and payments domain', origin: 'suggested_by_aivera' });
    const other = row('o', { name: 'Product judgement', origin: 'suggested_by_aivera' });
    const ddd = row('x', { name: 'Domain-driven design', origin: 'suggested_by_aivera' });
    const model = row('m', { name: 'Domain modelling', origin: 'suggested_by_aivera' });
    expect(visibleRows([generic, other, ddd, model], 'payments_fintech')).toEqual([other, ddd, model]);
    expect(
      visibleRows([row('k', { name: 'Retail industry knowledge', origin: 'suggested_by_aivera' })], 'payments_fintech'),
    ).toEqual([]);
    expect(visibleRows([generic, other], null)).toEqual([generic, other]);
  });
});

describe('Scenario: Regional knowledge never becomes mandatory or a location filter', () => {
  const pack = ids(packCompetencies(CATALOGUE_V1, 'payments_fintech', 'software_engineering'));
  const hint = row('h', { type: 'desirable', name: 'Aani instant payments', origin: 'domain_pack' });

  // SAFETY: mutation check: changeRow allowed type mandatory on a row named as a regional hint -> this test failed
  it('refuses Mandatory on a competency named as a regional hint', () => {
    expect(names(pack)).not.toContain(hint.name);
    expect(changeRow(CATALOGUE_V1, hint, { type: 'mandatory' })).toBeNull();
    expect(changeRow(CATALOGUE_V1, { ...hint, name: ' aani  INSTANT payments ' }, { type: 'mandatory' })).toBeNull();
  });

  it('allows any other change, and Mandatory on a core pack competency', () => {
    expect(changeRow(CATALOGUE_V1, hint, { levelNeeded: 3 })).toMatchObject({ levelNeeded: 3, type: 'desirable' });
    const core = byName(pack, 'Reconciliation and settlement');
    expect(changeRow(CATALOGUE_V1, core, { type: 'mandatory' })).toMatchObject({ type: 'mandatory' });
  });
});

describe('AIV-P1-289: the draft holds what the description asks for, with weights that add up', () => {
  it('a Credalent suggestion and a pack or regional row are suggestions; drafted and added rows are not', () => {
    expect(isSuggestion(row('a', { origin: 'suggested_by_aivera' }))).toBe(true);
    expect(isSuggestion(row('a', { origin: 'domain_pack' }))).toBe(true);
    expect(isSuggestion(row('a', { origin: 'from_description' }))).toBe(false);
    expect(isSuggestion(row('a', { origin: 'added_by_recruiter' }))).toBe(false);
  });

  // SAFETY: mutation check: balanced returned the rows unchanged -> this test failed (totals 85 and 115)
  it('ticking or unticking rebalances the kept rows to 100 at once, in proportion; an unticked row keeps its weight', () => {
    const drafted = [row('a', { weightPercent: 35 }), row('b', { weightPercent: 25 }), row('c', { weightPercent: 40 })];
    const suggestion = row('s', { origin: 'suggested_by_aivera', weightPercent: 15, removed: true });
    expect(balanced([...drafted, suggestion])).toEqual([...drafted, suggestion]);
    const ticked = balanced([...drafted, { ...suggestion, removed: false }]);
    expect(weightsTotal(ticked)).toBe(100);
    expect(ticked.map((r) => r.weightPercent)).toEqual([30, 22, 35, 13]);
    const unticked = balanced(ticked.map((r) => (r.id === 'b' ? { ...r, removed: true } : r)));
    expect(weightsTotal(unticked)).toBe(100);
    expect(unticked.map((r) => r.weightPercent)).toEqual([38, 22, 45, 17]);
  });

  // SAFETY: mutation check: balanced ignored the typed weights -> this test failed (the typed 60 was scaled)
  it('keeps the weight being typed and shares the rest; one that leaves no 1% each, or an invalid one, as stated', () => {
    const rows = [row('a', { weightPercent: 50 }), row('b', { weightPercent: 30 }), row('c', { weightPercent: 20 })];
    const typed = balanced(
      rows.map((r) => (r.id === 'a' ? { ...r, weightPercent: 60 } : r)),
      ['a'],
    );
    expect(typed.map((r) => r.weightPercent)).toEqual([60, 24, 16]);
    const all = balanced(
      rows.map((r) => (r.id === 'a' ? { ...r, weightPercent: 100 } : r)),
      ['a'],
    );
    expect(weightsTotal(all)).toBe(100);
    expect(all.every((r) => r.weightPercent >= 1)).toBe(true);
    const invalid = rows.map((r) => (r.id === 'a' ? { ...r, weightPercent: 0 } : r));
    expect(balanced(invalid, ['a'])).toEqual(invalid);
  });

  // SAFETY: mutation check: balanced held only the latest typed weight -> this test failed (50 became 43)
  it('keeps every weight the recruiter typed, so 50/30/20 can be set; the latest alone when the others leave no room', () => {
    const rows = [row('a', { weightPercent: 35 }), row('b', { weightPercent: 25 }), row('c', { weightPercent: 40 })];
    const set = (current: typeof rows, id: string, weightPercent: number) =>
      current.map((r) => (r.id === id ? { ...r, weightPercent } : r));
    const first = balanced(set(rows, 'a', 50), ['a']);
    expect(first.map((r) => r.weightPercent)).toEqual([50, 19, 31]);
    expect(balanced(set(first, 'b', 30), ['a', 'b']).map((r) => r.weightPercent)).toEqual([50, 30, 20]);
    const crowded = balanced(set(first, 'b', 60), ['c', 'a', 'b']);
    expect(crowded.find((r) => r.id === 'b')?.weightPercent).toBe(60);
    expect(weightsTotal(crowded)).toBe(100);
  });

  it('always totals 100, whatever the weights and however many rows are kept', () => {
    for (let n = 1; n <= 30; n++) {
      const rows = Array.from({ length: n }, (_, i) => row(`r${i}`, { weightPercent: ((i * 37) % 100) + 1 }));
      expect(weightsTotal(balanced(rows)), `${n} rows`).toBe(100);
      expect(weightsTotal(balanced(rows, ['r0'])), `${n} rows, one held`).toBe(100);
    }
  });
});

describe('AIV-P1-482: a row passes Done, and Balance the others proposes before it applies', () => {
  it.each([
    ['', 10, { name: true }],
    ['Board communication', 150, { weight: true }],
    ['Board communication', 0, { weight: true }],
    ['Board communication', 10, null],
  ] as const)('rowError("%s", %i)', (name, weightPercent, error) => {
    expect(rowError({ ...blankCompetency(), name, weightPercent })).toEqual(error);
  });

  it('holds the typed weight and lists only the rows it would change', () => {
    const rows = [
      row('a', { name: 'Own product outcomes', weightPercent: 20 }),
      row('b', { name: 'Set product strategy', weightPercent: 14 }),
      row('c', { name: 'Lead discovery', weightPercent: 68 }),
    ];
    const proposal = balanceProposal(rows, ['a']);
    expect(weightsTotal(proposal.rows)).toBe(100);
    expect(proposal.rows[0]?.weightPercent).toBe(20);
    expect(proposal.changes.map((c) => c.name)).not.toContain('Own product outcomes');
    expect(proposal.changes.every((c) => c.from !== c.to)).toBe(true);
    expect(rows.map((r) => r.weightPercent)).toEqual([20, 14, 68]);
  });
});

// AIV-P1-688, AIV-P1-696: each competency gets its group as the skill search placed it, with no button to press.
describe('placeSkills gives each competency its group (AIV-P1-696)', () => {
  const library = [
    { key: 'kubernetes', name: 'Kubernetes', source: 'platform' as const },
    { key: 'postgresql', name: 'PostgreSQL', source: 'workspace' as const },
  ];
  const found = [
    {
      key: 'kubernetes',
      name: 'Kubernetes',
      competencies: ['Cluster operations', 'Data platform'],
      quote: 'You run Kubernetes clusters.',
    },
    { key: null, name: 'Terraform', competencies: ['Cluster operations'], quote: 'You write Terraform.' },
    { key: 'postgresql', name: 'PostgreSQL', competencies: ['Data platform'], suggested: true as const },
    { key: 'gone', name: 'Gone', competencies: ['Data platform'], quote: 'x' },
  ];
  const rows = [
    { id: 'a', name: 'Cluster operations' },
    { id: 'b', name: 'Data platform' },
  ];

  it('puts a skill under every competency it serves, keeps a stated name for review, and drops a key the library lacks', () => {
    expect(placeSkills(found, library).map((s) => [s.name, s.key, s.source, s.competency, !!s.suggested])).toEqual([
      ['Kubernetes', 'kubernetes', 'platform', 'Cluster operations', false],
      ['Kubernetes', 'kubernetes', 'platform', 'Data platform', false],
      ['Terraform', null, 'platform', 'Cluster operations', false],
      ['PostgreSQL', 'postgresql', 'workspace', 'Data platform', true],
    ]);
  });

  // SAFETY: mutation check: dropped `|| suggested` from skillsJson's skip -> this test failed (an unpicked suggestion was saved)
  it('saves each kept skill once with all its competencies, never a name for review or an unpicked suggestion', () => {
    const tags = tagsFor(rows, placeSkills(found, library));
    expect(JSON.parse(skillsJson(tags, rows))).toEqual([
      { key: 'kubernetes', source: 'platform', competencies: ['Cluster operations', 'Data platform'] },
    ]);
    const picked = tags.map(({ suggested: _offered, ...t }) => t);
    expect(JSON.parse(skillsJson(picked, rows))).toContainEqual({
      key: 'postgresql',
      source: 'workspace',
      competencies: ['Data platform'],
    });
  });
});

// AIV-P1-697: the description on the left marks what became each competency, numbered as the table lists them.
const mapText = 'You ship assistants.\n- You run evals.\nYou run evals.\nMentor juniors.';
const markRow = (id: string, quote: string, extra: Partial<DraftRow> = {}): DraftRow =>
  ({
    id,
    origin: 'from_description',
    removed: false,
    excerpts: [{ text: `x ${quote}`, start: 2, end: 2 + quote.length }],
    ...extra,
  }) as DraftRow;

describe('descriptionMarks numbers each kept competency and marks the line it came from', () => {
  // SAFETY: mutation check: dropped `start < 0 ||` from descriptionMarks -> this test failed (an unmapped line was marked)
  it('numbers only kept description rows, marks each cited span once, and skips a span it cannot find', () => {
    const marks = descriptionMarks(mapText, [
      markRow('a', 'You ship assistants.'),
      markRow('s', 'Mentor juniors.', { origin: 'suggested_by_aivera' }),
      markRow('r', 'Mentor juniors.', { removed: true }),
      markRow('b', 'You run evals.'),
      markRow('c', 'ship assistants'),
      markRow('d', 'Not in the text.'),
    ]);
    expect(marks.numbers).toEqual({ a: 1, b: 2, c: 3, d: 4 });
    // A line the description does not hold is numbered but never marked, even when it is the only one.
    expect(descriptionMarks(mapText, [markRow('d', 'Not in the text.')]).citations).toEqual([]);
    expect(marks.citations).toEqual([
      { start: 0, end: 20, sourceId: 'a' },
      { start: mapText.indexOf('You run evals.'), end: mapText.indexOf('You run evals.') + 14, sourceId: 'b' },
    ]);
  });
});

const summaryRow = (id: string, over: Partial<DraftRow> = {}): DraftRow => ({
  ...blankCompetency(),
  id,
  removed: false,
  name: id,
  ...over,
});
const summaryTag = (rowId: string, name: string, over: Partial<SkillTag> = {}): SkillTag => ({
  rowId,
  key: name,
  source: 'platform',
  name,
  ...over,
});

// AIV-P1-781 (F72): what is left of `text` with these words cited.
const left = (text: string, ...cited: string[]) =>
  unusedLines(
    text,
    cited.map((quote) => ({ start: text.indexOf(quote), end: text.indexOf(quote) + quote.length })),
  ).map(({ line }) => line);
describe('unusedLines lists what of the description nothing accounts for', () => {
  // SAFETY: mutation check: the walk over a partly used line replaced by `return []` -> these tests failed
  it.each([
    ['Python, SQL and clear written English.', ['Python'], ['SQL, clear written English']],
    ['- Python and clear written English', ['Python'], ['clear written English']],
    ['Python / SQL / Kafka.', ['Python'], ['SQL, Kafka']],
    ['Python plus clear written English.', ['Python'], ['clear written English']],
    ['Strong Python skills with clear written English.', ['Python'], ['clear written English']],
    ['You need Python (Kubernetes a plus).', ['Python'], ['Kubernetes a plus']],
  ])('%s cited for %s', (text, cited, expected) => expect(left(text, ...cited)).toEqual(expected));

  it.each([
    ['Python, SQL and clear written English.', ['Python', 'SQL', 'clear written English']],
    ['You will build models in Python, and more.', ['build models in Python']],
    ['You will design and build models, as well.', ['build models']],
    ['Strong experience with Python.', ['Python']],
    ['Strong Python skills with the team.', ['Python']],
    ['Handle 10,000 requests a day', ['Handle 10,000 requests']],
  ])('says nothing of the joining words left in %s', (text, cited) => expect(left(text, ...cited)).toEqual([]));

  // AIV-P1-800: a need said twice is used once a competency is named for it, and only then.
  it.each([
    ['Stakeholder communication.', 'Stakeholder communication', true],
    ['Arabic.', 'Arabic language skills', true],
    ['Management experience required.', 'Stakeholder management', false],
    ['Leadership.', 'Technical leadership', false],
    ['Design systems.', 'Distributed systems design', false],
    ['5 years required.', '5 years of product ownership', false],
  ])('%s beside the competency "%s" is used: %s', (text, name, used) =>
    expect(unusedLines(text, [], [name])).toHaveLength(used ? 0 : 1),
  );

  it('lists an uncited line whole, and never a heading', () => {
    expect(left('Requirements:\n- Clear written English\n- Python', 'Python')).toEqual(['Clear written English']);
  });
});

describe('AIV-P1-698: the summary strip and the "Missing skills" filter', () => {
  // SAFETY: mutation check: summaryOf counted removed rows and suggested tags -> this test failed
  it('counts the kept competencies and their picked skills only, with one weight block each', () => {
    const rows = [
      summaryRow('a', { weightPercent: 60 }),
      summaryRow('b', { weightPercent: 40, type: 'desirable' }),
      summaryRow('c', { removed: true }),
    ];
    const summary = summaryOf(rows, [
      summaryTag('a', 'Prompting'),
      summaryTag('a', 'Agents', { key: null }),
      summaryTag('b', 'prompting'),
      summaryTag('b', 'Offered only', { suggested: true }),
      summaryTag('c', 'Of a removed row'),
    ]);
    expect(summary).toMatchObject({ mandatory: 1, desirable: 1, skills: 2, forReview: 1, missing: [] });
    expect(summary.blocks.map((b) => [b.id, b.weight, b.desirable])).toEqual([
      ['a', 60, false],
      ['b', 40, true],
    ]);
    expect(summary.blocks.reduce((sum, b) => sum + b.weight, 0)).toBe(100);
  });

  it('names a competency with no picked skill as missing, even with a suggestion on offer', () => {
    const rows = [summaryRow('a'), summaryRow('b'), summaryRow('c', { removed: true })];
    expect(
      summaryOf(rows, [summaryTag('a', 'Prompting'), summaryTag('b', 'Evals', { suggested: true })]).missing,
    ).toEqual(['b']);
  });
});

const readBack = (kept: unknown) => keptDraftSchema.parse(JSON.parse(JSON.stringify(kept)));

describe('AIV-P1-743: the kept draft holds the skill tags', () => {
  const draft: KeptDraft = {
    values: {
      ...(Object.fromEntries(
        ['jobType', 'title', 'description', 'team', 'clientId', 'location', 'hiringOwnerUserId'].map((k) => [k, '']),
      ) as Record<
        'jobType' | 'title' | 'description' | 'team' | 'clientId' | 'location' | 'hiringOwnerUserId',
        string
      >),
      workMode: '',
      applicationsCloseOn: '',
      notes: '',
      seniorityTrack: '',
      seniorityLevel: '',
      ...factsToValues(null),
    },
    rows: [],
    typed: [],
    skills: [
      { rowId: 'b', key: null, source: 'platform', name: 'Typed by hand' },
      { rowId: 'a', key: 'prompting', source: 'workspace', name: 'Prompting', quote: 'Write prompts.' },
      { rowId: 'a', key: 'evals', source: 'platform', name: 'Evals', suggested: true },
    ],
    industry: null,
    drafted: {
      jobType: 'product_management',
      industry: null,
      leftOutNonSkill: false,
      leftOutLine: null,
      guardNotes: [],
      skillsForReview: 1,
      skillsUnavailable: true,
    },
    copiedFrom: null,
  };
  it('reads back the tags in order, and what the skill notices need', () => {
    expect(readBack(draft)).toEqual(draft);
  });

  it('keeps a pack competency flagged deprecated', () => {
    const flagged: DraftRow = {
      ...blankCompetency(),
      id: 'a',
      removed: false,
      origin: 'domain_pack',
      pack: { key: 'banking', version: 1 },
      deprecated: true,
    };
    expect(readBack({ ...draft, rows: [flagged] }).rows).toEqual([flagged]);
  });

  // SAFETY: mutation check: the `.default([])` of `skills` removed -> this test failed (the old draft did not parse)
  it('still reads a draft kept before it, with no skill made up', () => {
    const { skills: _skills, ...old } = draft;
    expect(readBack(old)).toEqual({ ...draft, skills: [] });
  });

  it('refuses no name, quote or number of tags the page can produce', () => {
    const tag = {
      rowId: 'a',
      key: null,
      source: 'platform' as const,
      name: 'n'.repeat(120),
      quote: 'q'.repeat(DESCRIPTION_MAX),
    };
    const many = { ...draft, skills: Array.from({ length: 500 }, () => tag) };
    expect(readBack(many).skills).toEqual(many.skills);
  });
});
