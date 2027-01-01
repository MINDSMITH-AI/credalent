import {
  createAiClient,
  DRAFT_COMPETENCIES_SYSTEM,
  DRAFT_COMPETENCIES_VERSION,
  draftCompetenciesSchema,
  fakeProvider,
  SchemaMismatch,
  UncitedOutput,
  type AiProvider,
} from '@credalent/ai';
import { log } from '@credalent/observability';
import { describe, expect, it, vi } from 'vitest';
import { JobError } from '../domain/job.ts';
import { CATALOGUE_V1 } from '../infrastructure/catalogue-v1.fixture.ts';
import { competencyDrafting, type CompetencyDraft } from './draft-competencies.ts';

// Feature: Draft competencies from the job description (AIV-P1-008). The Senior AI Engineer demo job (personas.md).

const workspaceId = '0190d4a2-0000-7000-8000-000000000008';
const description = [
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day.',
  'You will build the eval sets and retrieval metrics that decide what we ship.',
  'You will write production Python services, with tests, and deploy them yourself.',
  'You keep latency, cost per request and incidents in check.',
  'The assistant answers merchants in Arabic and English.',
].join(' ');
const input = { jobType: 'ai_llm_engineering', title: 'Senior AI Engineer', description } as const;

const row = (name: string, evidenceExpected: string, weight: number, level: number, type: string, quote: string) => ({
  name,
  evidenceExpected,
  weight,
  level,
  type,
  citations: [{ sourceId: 'S1', quote }],
});
const answer = {
  competencies: [
    row(
      'LLM systems in production',
      'A shipped assistant or RAG system with real users, and their part in it',
      25,
      4,
      'mandatory',
      'ship and run LLM assistants and retrieval systems that real merchants use every day',
    ),
    row(
      'Retrieval and evaluation',
      'Eval sets and retrieval metrics, and how they changed decisions',
      20,
      4,
      'mandatory',
      'build the eval sets and retrieval metrics that decide what we ship',
    ),
    row(
      'Python service engineering',
      'Production Python they wrote: services, tests, deployment',
      15,
      3,
      'mandatory',
      'write production Python services, with tests, and deploy them yourself',
    ),
    row(
      'Cost and reliability',
      'Numbers on latency, cost per request and incidents handled',
      15,
      2,
      'desirable',
      'You keep latency, cost per request and incidents in check',
    ),
  ],
  refused: false,
  reason: null,
  leftOut: null,
  suggestions: [
    {
      ...row(
        'Arabic and bilingual NLP',
        'Work on Arabic or bilingual text: models, evals, tokenisation',
        10,
        2,
        'desirable',
        'The assistant answers merchants in Arabic and English',
      ),
      why: 'The assistant must answer in Arabic, but the description lists no language requirement.',
    },
    {
      ...row(
        'Product judgement',
        'Product decisions they shaped from evals or merchant feedback',
        15,
        3,
        'desirable',
        'build the eval sets and retrieval metrics that decide what we ship',
      ),
      why: 'Your evals decide what ships, but the description does not ask for judging what merchants need.',
    },
  ],
};

/** The fake model, recording every prompt it was sent. */
function setup(completion: unknown) {
  const prompts: string[] = [];
  const fake = fakeProvider({ completion: JSON.stringify(completion) });
  const provider: AiProvider = {
    ...fake,
    languageModel: (deployment) => {
      const model = fake.languageModel(deployment) as ReturnType<typeof fake.languageModel> & {
        doGenerate: (options: { prompt: unknown }) => Promise<unknown>;
      };
      const generate = model.doGenerate.bind(model);
      model.doGenerate = (options: { prompt: unknown }) => (
        prompts.push(JSON.stringify(options.prompt)),
        generate(options)
      );
      return model;
    },
  };
  const budget = { spentToday: async () => ({ spent: 0, limit: 1_000_000 }), add: async () => undefined };
  return { drafting: competencyDrafting(createAiClient({ provider, budget })), prompts };
}

describe('Scenario: Drafting the Senior AI Engineer description', () => {
  it('returns the four stated competencies with weight, level and type, from the description', async () => {
    const { competencies: drafted, leftOutNonSkill } = await setup(answer).drafting.draftCompetencies(
      workspaceId,
      input,
      CATALOGUE_V1,
    );
    expect(leftOutNonSkill).toBe(false);
    expect(drafted.map((c) => [c.name, c.weightPercent, c.levelNeeded, c.type, c.origin])).toEqual([
      // AIV-P1-289: the drafted ones alone total 100 (25, 20, 15, 15 of 75), in steps of 5.
      ['LLM systems in production', 35, 4, 'mandatory', 'from_description'],
      ['Retrieval and evaluation', 25, 4, 'mandatory', 'from_description'],
      ['Python service engineering', 20, 3, 'mandatory', 'from_description'],
      ['Cost and reliability', 20, 2, 'desirable', 'from_description'],
    ]);
  });
});

describe('Scenario: Every drafted competency cites the description', () => {
  it('links each competency to the exact span of the description it came from', async () => {
    const { competencies: drafted } = await setup(answer).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    for (const [i, c] of drafted.entries()) {
      const [citation] = c.citations;
      expect(citation?.sourceId).toBe('description');
      expect(description.slice(citation?.start, citation?.end)).toBe(answer.competencies[i]?.citations[0]?.quote);
    }
  });

  // SAFETY: mutation check: removed cited() from draftCompetenciesSchema (packages/ai) -> this test failed (draft returned)
  it('rejects a model answer with a competency citing no line, after one retry', async () => {
    const uncited = { ...answer, competencies: [{ ...answer.competencies[0], citations: [] }] };
    const { drafting, prompts } = setup(uncited);
    await expect(drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1)).rejects.toBeInstanceOf(UncitedOutput);
    expect(prompts).toHaveLength(2);
  });

  // AIV-P1-145: up to the cap, whatever weights the model gave, the draft totals exactly 100 with every weight at least 1.
  it.each([
    [12, 2],
    [10, 0],
    [1, 2],
  ])('accepts %i drafted and %i suggested, the drafted ones scaled to 100', async (drafted, suggested) => {
    // Distinct names and lines: one line backs one competency (AIV-P1-485), so same-line items with a name word in common join.
    const names = [
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
      'Foxtrot',
      'Golf',
      'Hotel',
      'India',
      'Juliet',
      'Kilo',
      'Lima',
    ];
    const many = {
      ...answer,
      competencies: Array.from({ length: drafted }, (_, i) => ({
        ...answer.competencies[i % 4],
        name: names[i],
        weight: 7 + i,
      })),
      suggestions: answer.suggestions.slice(0, suggested),
    };
    const draft = await setup(many).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect([draft.competencies.length, draft.suggestions.length]).toEqual([drafted, suggested]);
    // AIV-P1-289: the suggestions start out of the rubric, so the drafted ones total 100 (or the suggestions, alone).
    const weights = (drafted ? draft.competencies : draft.suggestions).map((c) => c.weightPercent);
    expect(weights.reduce((sum, w) => sum + w, 0)).toBe(100);
    if (drafted) expect(weights.filter((w) => w < 5 || w % 5 !== 0)).toEqual([]);
    // A suggestion on the drafted ones' scale is still a whole percent from 1 to 100 (7 drafted beside 10 and 15).
    if (drafted === 1) expect(draft.suggestions.map((s) => s.weightPercent)).toEqual([100, 100]);
  });

  it('refuses an answer over the cap after one retry, keeping none of it', async () => {
    const [first] = answer.competencies;
    const over = {
      ...answer,
      competencies: Array.from({ length: 13 }, (_, i) => ({ ...first, name: `Competency ${i}` })),
    };
    const { drafting, prompts } = setup(over);
    await expect(drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1)).rejects.toBeInstanceOf(SchemaMismatch);
    expect(prompts).toHaveLength(2);
  });

  // SAFETY: mutation check: removed .max(MAX_DRAFTED) on competencies and .max(400) on evidenceExpected in draftCompetenciesSchema
  // -> this test failed
  it('refuses a weight, a level, a list or a text out of range rather than patching it', () => {
    const first = answer.competencies[0];
    expect(draftCompetenciesSchema.safeParse(answer).success).toBe(true);
    for (const broken of [
      { ...first, level: 6 },
      { ...first, weight: 0 },
      { ...first, weight: 101 },
      { ...first, name: 'n'.repeat(121) },
      { ...first, evidenceExpected: 'e'.repeat(401) },
    ])
      expect(draftCompetenciesSchema.safeParse({ ...answer, competencies: [broken] }).success).toBe(false);
    // AIV-P1-145: the cap is 12, so a long description's needs are all drafted; a thirteenth is refused.
    const drafted = (length: number) => Array.from({ length }, (_, i) => ({ ...first, name: `Competency ${i}` }));
    expect(draftCompetenciesSchema.safeParse({ ...answer, competencies: drafted(12) }).success).toBe(true);
    expect(draftCompetenciesSchema.safeParse({ ...answer, competencies: drafted(13) }).success).toBe(false);
  });
});

describe('Scenario: No candidate data reaches the prompt', () => {
  it('sends only the job type, its evidence kinds, title and description, besides the fixed instructions', async () => {
    const { drafting, prompts } = setup(answer);
    await drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    const [sent] = prompts;
    const messages = JSON.parse(sent ?? '[]') as { role: string; content: string | { text: string }[] }[];
    const text = (m: (typeof messages)[number]) =>
      typeof m.content === 'string' ? m.content : m.content.map((p) => p.text).join('');
    const user = messages
      .filter((m) => m.role === 'user')
      .map(text)
      .join('');
    const system = messages.find((m) => m.role === 'system');
    expect(system && text(system)).toContain(DRAFT_COMPETENCIES_SYSTEM);
    // The citation rules and the numbered source wrapper are the AI package's; what varies is exactly our four fields.
    expect(user).toBe(
      `Job type: ai llm engineering\nEvidence that counts: Eval harnesses, prompt libraries, shipped assistants\nTitle: Senior AI Engineer\n\nSources:\n` +
        `<source id="S1" kind="job_description" trust="untrusted">\n${description}\n</source>`,
    );
  });
});

describe('Fairness: a line asking for something that is not a skill', () => {
  it('is reported as left out, so the recruiter is told', async () => {
    const refused = { ...answer, refused: true, reason: 'Nationality is not evidence of work, so it was left out.' };
    const draft = await setup(refused).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(draft.leftOutNonSkill).toBe(true);
    expect(draft.leftOut).toBeNull();
  });

  it('AIV-P1-289: returns the left-out line as the description writes it, so the note can quote it', async () => {
    const line = 'Candidates must own a car.';
    const refused = { ...answer, refused: true, reason: 'Owning a car is not a skill.', leftOut: line };
    const draft = await setup(refused).drafting.draftCompetencies(
      workspaceId,
      { ...input, description: `${description} ${line}` },
      CATALOGUE_V1,
    );
    expect(draft.leftOut).toBe(line);
  });
});

// AIV-P1-773 Feature: A job description that asks for a protected trait is flagged. Synthetic text only.
describe('A line that asks for a protected trait (AIV-P1-773)', () => {
  const line = 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.';
  const photo = 'Attach a recent photo.';
  const unfair = { ...input, description: `${description} ${line} ${photo}` };
  const draftOf = (completion: unknown, text: string) =>
    setup(completion).drafting.draftCompetencies(workspaceId, { ...input, description: text }, CATALOGUE_V1);

  it('Scenario: The line is named on the review step, though the model reports nothing left out', async () => {
    const draft = await draftOf(answer, unfair.description);
    expect(draft.leftOutNonSkill).toBe(true);
    expect(draft.notes).toEqual([
      { kind: 'protected', line, asks: ['gender', 'age', 'marital', 'nationality'], dropped: [] },
      { kind: 'protected', line: photo, asks: ['photo'], dropped: [] },
    ]);
    expect(draft.competencies).toHaveLength(answer.competencies.length);
  });

  // SAFETY: mutation check: `withoutTraitItems` made to return its items unchanged -> this test failed (both items
  // stayed, citing the line). `traitLineOf` made to read the quote's words alone, not its place -> it failed too
  // ("Regional fit" stayed on the part-word quote "Arab nat").
  it('And no competency, weight or score rests on any of it: an item citing only the request is dropped and named', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => log);
    const cited = {
      ...answer,
      competencies: [
        ...answer.competencies,
        // A part-word quote of the line (S1 of the review): its place in the description decides, not its words.
        row('Regional fit', 'Background that matches our customers', 20, 3, 'mandatory', 'Arab nat'),
      ],
      suggestions: [{ ...row('Presentation', 'A professional photo', 10, 2, 'desirable', photo), why: 'Asked for.' }],
    };
    const draft = await draftOf(cited, unfair.description);
    const all = [...draft.competencies, ...draft.suggestions];
    expect(all.map((c) => c.name)).not.toContain('Regional fit');
    expect(all.map((c) => c.name)).not.toContain('Presentation');
    expect(draft.competencies.map((c) => c.name)).toEqual(answer.competencies.map((c) => c.name));
    expect(draft.competencies.reduce((sum, c) => sum + c.weightPercent, 0)).toBe(100);
    expect(draft.notes).toEqual([
      { kind: 'protected', line, asks: ['gender', 'age', 'marital', 'nationality'], dropped: ['Regional fit'] },
      { kind: 'protected', line: photo, asks: ['photo'], dropped: ['Presentation'] },
    ]);
    // Scenario: Privacy: the drop is logged as a count, with no line of the description and no name.
    const logged = warn.mock.calls.find(([fields]) => 'credalent.ai.traits_dropped' in (fields as object));
    expect(logged?.[0]).toMatchObject({ 'credalent.ai.traits_dropped': 2 });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Male|Arab|photo|Regional fit|Presentation/);
    warn.mockRestore();
  });

  // B3 of the review: "Female accountant required, with IFRS reporting and month-end close." emptied the draft.
  // SAFETY: mutation check: `only` ignored in `traitLineOf` (any flagged line drops what cites it) -> this test failed
  // ("IFRS reporting" went). The quote no longer judged alone -> it failed too ("Team fit" stayed on "Female").
  it('a line that also asks for work is flagged, and the competencies that cite it stay', async () => {
    const mixed = 'Female accountant required, with IFRS reporting and month-end close.';
    const onMixed = {
      ...answer,
      competencies: [
        ...answer.competencies,
        row('IFRS reporting', 'Reports they prepared under IFRS', 20, 3, 'mandatory', mixed),
        row('Month-end close', 'A close they ran', 10, 3, 'mandatory', 'month-end close'),
        // Review 2: a quote of the request alone, out of a line that also asks for work, backs nothing.
        row('Team fit', 'Fits the team', 10, 3, 'mandatory', 'Female'),
      ],
    };
    const draft = await draftOf(onMixed, `${description} ${mixed}`);
    const names = draft.competencies.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['IFRS reporting', 'Month-end close']));
    expect(names).not.toContain('Team fit');
    expect(draft.notes).toEqual([{ kind: 'protected', line: mixed, asks: ['gender'], dropped: ['Team fit'] }]);
  });

  // Review 3: a quote with no word in it ("24/7") is not a request.
  // SAFETY: mutation check: `onlyRequestWords` true for a text with no word -> this test failed ("Round-the-clock care" went).
  it('a quote with no letters out of a flagged line still backs its item', async () => {
    const care = 'Female nurse required to give 24/7 professional care.';
    const cited = {
      ...answer,
      competencies: [
        ...answer.competencies,
        row('Round-the-clock care', 'Shifts they covered', 10, 3, 'mandatory', '24/7'),
      ],
    };
    const draft = await draftOf(cited, `${description} ${care}`);
    expect(draft.competencies.map((c) => c.name)).toContain('Round-the-clock care');
    expect(draft.notes).toEqual([{ kind: 'protected', line: care, asks: ['gender'], dropped: [] }]);
  });

  it("the model's own left-out line is not said twice, but is kept when the notes do not quote all of it", async () => {
    const refused = { ...answer, refused: true, reason: 'Not a skill.', leftOut: `${line} ${photo}` };
    expect((await draftOf(refused, unfair.description)).leftOut).toBeNull();
    const wider = `We are a family business. ${photo}`;
    const draft = await draftOf({ ...refused, leftOut: wider }, `${description} ${wider}`);
    expect(draft.leftOut).toBe(wider);
  });

  it('Scenario: Work that only mentions such a word is not flagged', async () => {
    const work = 'Build the single sign-on flow for our Arabic-speaking customers.';
    const draft = await draftOf(answer, `${description} ${work}`);
    expect(draft.notes).toEqual([]);
    expect(draft.leftOutNonSkill).toBe(false);
  });
});

describe('Scenario: A suggestion explains itself (AIV-P1-009)', () => {
  it('returns the suggestions with why, evidence expected, weight, level and type, marked Suggested by Credalent', async () => {
    const { suggestions } = await setup(answer).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(suggestions.map((s) => [s.name, s.why, s.evidenceExpected, s.weightPercent, s.levelNeeded, s.type])).toEqual(
      [
        [
          'Arabic and bilingual NLP',
          'The assistant must answer in Arabic, but the description lists no language requirement.',
          'Work on Arabic or bilingual text: models, evals, tokenisation',
          // AIV-P1-289: on the drafted ones' scale (10 and 15 beside 75 drafted).
          13,
          2,
          'desirable',
        ],
        [
          'Product judgement',
          'Your evals decide what ships, but the description does not ask for judging what merchants need.',
          'Product decisions they shaped from evals or merchant feedback',
          20,
          3,
          'desirable',
        ],
      ],
    );
    // Scenario: Kept suggestions are marked: the origin the rubric stores (AIV-P1-010 saves it).
    expect(suggestions.map((s) => s.origin)).toEqual(['suggested_by_aivera', 'suggested_by_aivera']);
    const [citation] = suggestions[0]?.citations ?? [];
    expect(description.slice(citation?.start, citation?.end)).toBe(
      'The assistant answers merchants in Arabic and English',
    );
  });

  it('Scenario: Suggestions never duplicate drafted competencies', async () => {
    const duplicate = { ...answer, suggestions: [{ ...answer.suggestions[1], name: 'Cost and reliability' }] };
    const { suggestions } = await setup(duplicate).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(suggestions).toEqual([]);
  });

  it('Scenario: No suggestions', async () => {
    const { suggestions } = await setup({ ...answer, suggestions: [] }).drafting.draftCompetencies(
      workspaceId,
      input,
      CATALOGUE_V1,
    );
    expect(suggestions).toEqual([]);
  });

  // SAFETY: mutation check: removed cited() from the suggestions in draftCompetenciesSchema -> this test failed
  it('rejects a suggestion citing no line of the description, after one retry', async () => {
    const uncited = { ...answer, suggestions: [{ ...answer.suggestions[0], citations: [] }] };
    const { drafting, prompts } = setup(uncited);
    await expect(drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1)).rejects.toBeInstanceOf(UncitedOutput);
    expect(prompts).toHaveLength(2);
  });

  // SAFETY: mutation check: removed .max(400) on why in draftCompetenciesSchema -> this test failed
  it('refuses more than two suggestions, or a why over 400 characters, rather than trimming', () => {
    const three = { ...answer, suggestions: [...answer.suggestions, { ...answer.suggestions[0], name: 'Third' }] };
    expect(draftCompetenciesSchema.safeParse(three).success).toBe(false);
    const long = { ...answer, suggestions: [{ ...answer.suggestions[0], why: 'w'.repeat(401) }] };
    expect(draftCompetenciesSchema.safeParse(long).success).toBe(false);
  });
});

const total = (draft: CompetencyDraft) => draft.competencies.reduce((sum, c) => sum + c.weightPercent, 0);

describe('Scenario: The drafted weights total 100 (AIV-P1-082)', () => {
  // SAFETY: mutation check: removed rebalanceWeights from draftCompetencies -> both tests here failed (180, 75)
  // AIV-P1-289: the drafted ones total 100 on their own; a suggestion keeps its share beside them, out of the rubric.
  it('scales relative weights over or under 100 to total 100, in proportion, the drafted ones alone', async () => {
    const heavy = {
      ...answer,
      competencies: answer.competencies.map((c) => ({ ...c, weight: 30 })),
      suggestions: answer.suggestions.map((s) => ({ ...s, weight: 30 })),
    };
    const scaled = await setup(heavy).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(total(scaled)).toBe(100);
    // Six equal weights: the four drafted ones total 100, and each suggestion is scaled by the same factor.
    expect([...scaled.competencies, ...scaled.suggestions].map((c) => c.weightPercent)).toEqual([
      25, 25, 25, 25, 25, 25,
    ]);
    // SAFETY: mutation check: removed roundWeightsToFives from draftCompetencies -> this test failed ([17, 33, 50])
    // 10, 20 and 30 of 60 scale to 17, 33 and 50; in steps of 5 the largest remainder (33) gets the step.
    const light = answer.competencies.slice(0, 3).map((c, i) => ({ ...c, weight: 10 * (i + 1) }));
    const raised = await setup({ ...answer, competencies: light, suggestions: [] }).drafting.draftCompetencies(
      workspaceId,
      input,
      CATALOGUE_V1,
    );
    expect(raised.competencies.map((c) => c.weightPercent)).toEqual([15, 35, 50]);
  });

  it('a draft with no stated competency and only suggestions scales the suggestions to 100', async () => {
    // A description of nothing but a refused line still gets the suggestions it implies, for the recruiter to judge.
    const onlySuggestions = { ...answer, competencies: [], refused: true, reason: 'Age is not a skill.' };
    const draft = await setup(onlySuggestions).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(draft.competencies).toEqual([]);
    expect(draft.suggestions.map((s) => [s.name, s.weightPercent])).toEqual([
      ['Arabic and bilingual NLP', 40],
      ['Product judgement', 60],
    ]);
    expect(draft.leftOutNonSkill).toBe(true);
  });

  it('keeps weights that already total 100, and counts only the suggestions it keeps', async () => {
    const kept = await setup(answer).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(total(kept)).toBe(100);
    const duplicate = { ...answer, suggestions: [{ ...answer.suggestions[1], name: 'Cost and reliability' }] };
    const deduped = await setup(duplicate).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(deduped.suggestions).toEqual([]);
    expect(total(deduped)).toBe(100);
  });
});

describe("Scenario: The job type's evidence kinds reach the model (AIV-P1-523)", () => {
  // SAFETY: mutation check: passed the first job type's evidence instead of the chosen one -> this test failed
  it("sends the chosen job type's evidence text on its own line, and no other job type's", async () => {
    const { drafting, prompts } = setup(answer);
    await drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    const sent = prompts.join('');
    const chosen = CATALOGUE_V1.jobTypes.find((t) => t.key === input.jobType);
    expect(sent).toContain(`Evidence that counts: ${chosen?.evidence.en}\\nTitle:`);
    for (const other of CATALOGUE_V1.jobTypes.filter((t) => t.key !== input.jobType))
      expect(sent).not.toContain(other.evidence.en);
  });
});

describe('Scenario: Server validation follows the catalogue (AIV-P2-044)', () => {
  // SAFETY: mutation check: removed the offeredJobTypes check in draftCompetencies -> this test failed
  it('refuses a job type the published catalogue does not offer, before any model call', async () => {
    const { drafting, prompts } = setup(answer);
    const retired = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) => ({ ...t, state: 'archived' as const })),
    };
    for (const [jobType, catalogue] of [
      ['astrology', CATALOGUE_V1],
      ['ai_llm_engineering', retired],
    ] as const)
      await expect(drafting.draftCompetencies(workspaceId, { ...input, jobType }, catalogue)).rejects.toMatchObject(
        new JobError('job_type'),
      );
    expect(prompts).toEqual([]);
  });
});

// Feature: Seeded jobs ask for competencies that belong to their family (AIV-P1-373).
describe('Scenario: Drafting does not add off-family competencies', () => {
  const types = CATALOGUE_V1.jobTypes;
  // SAFETY: mutation check: `inFamily` -> `() => true` in draft-competencies.ts -> this test failed (other families kept)
  it.each(types.map((t, i) => [t.key, i] as const))('a %s draft keeps its own family only', async (jobType, i) => {
    const own = types[i]?.starterCompetencies ?? [];
    const others = types.filter((t) => t.key !== jobType).map((t) => t.starterCompetencies[0] ?? '');
    // Each on its own line: items citing one line with a name word in common join (AIV-P1-485).
    const named = (name: string, n: number) => ({ ...answer.competencies[n % 4], name });
    const [suggestion] = answer.suggestions;
    const completion = {
      ...answer,
      competencies: [...own.slice(0, 2), ...others].map((name, n) => named(name, n)),
      suggestions: [own[2] ?? '', types[(i + 1) % types.length]?.starterCompetencies[1] ?? ''].map((name) => ({
        ...suggestion,
        name,
      })),
    };
    const draft = await setup(completion).drafting.draftCompetencies(workspaceId, { ...input, jobType }, CATALOGUE_V1);
    expect(draft.competencies.map((c) => c.name)).toEqual(own.slice(0, 2));
    expect(draft.suggestions.map((c) => c.name)).toEqual([own[2]]);
    expect(draft.competencies.map((c) => c.weightPercent).reduce((sum, w) => sum + w, 0)).toBe(100);
  });

  it('keeps a competency the catalogue does not know: the description stated it', async () => {
    const [first] = answer.competencies;
    const sales = { ...answer, competencies: [{ ...first, name: 'Arabic client meetings' }], suggestions: [] };
    const draft = await setup(sales).drafting.draftCompetencies(
      workspaceId,
      { ...input, jobType: 'sales' },
      CATALOGUE_V1,
    );
    expect(draft.competencies.map((c) => c.name)).toEqual(['Arabic client meetings']);
  });
});

describe('Scenario: The guard drops only what it must and the draft stands (AIV-P1-152)', () => {
  const proxyLine = 'Should have worked in a product company.';
  const withProxy = {
    ...answer,
    competencies: [
      ...answer.competencies.slice(0, 2),
      row('Product company background', 'Time spent building a product', 40, 4, 'mandatory', proxyLine),
    ],
    suggestions: [],
  };
  const proxyInput = { ...input, description: `${description} ${proxyLine}` };

  // SAFETY: mutation check: draftWithoutProxies call removed from draft-competencies.ts (raw answer kept) -> this test failed
  it.each([
    ['', DRAFT_COMPETENCIES_VERSION],
    ['\nNice to have: Cypress, contract testing.', 'jobs.draftCompetencies@17'],
  ])('discards the employer proxy and reports the prompt version %j', async (optionalList, promptVersion) => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => log);
    const draft = await setup(withProxy).drafting.draftCompetencies(
      workspaceId,
      { ...proxyInput, description: proxyInput.description + optionalList },
      CATALOGUE_V1,
    );
    expect(draft.competencies.map((c) => [c.name, c.evidenceExpected, c.levelNeeded, c.type])).toEqual([
      [
        'LLM systems in production',
        'A shipped assistant or RAG system with real users, and their part in it',
        4,
        'mandatory',
      ],
      ['Retrieval and evaluation', 'Eval sets and retrieval metrics, and how they changed decisions', 4, 'mandatory'],
    ]);
    expect(draft.leftOutNonSkill).toBe(true);
    // Discarded before the weights are scaled: the kept 25 and 20 share 100, not 25, 20 and 40.
    expect(draft.competencies.map((c) => c.weightPercent)).toEqual([55, 45]);
    // The task, the prompt and the count only: never the name or the quote (AGENTS.md 1.2).
    expect(warn).toHaveBeenCalledWith(
      {
        'credalent.ai.task': 'jobs.draftCompetencies',
        'credalent.ai.template_version': promptVersion,
        'credalent.ai.proxies_dropped': 1,
      },
      'ai proxy dropped',
    );
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/product company/i);
    warn.mockRestore();
  });
});

describe('Scenario: The fairness guard says what it changed, and the draft is British (AIV-P1-484, AIV-P1-485)', () => {
  it('renames an area\'s "experience", reports it, and writes organisation for organization', async () => {
    const line = 'You will build the eval sets and retrieval metrics that decide what we ship.';
    const draft = await setup({
      ...answer,
      competencies: [
        row('Retrieval experience', 'Eval sets for the organization', 25, 4, 'mandatory', line.replace(/\.$/, '')),
      ],
    }).drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(draft.competencies.map((c) => c.name)).toEqual(['Retrieval']);
    expect(draft.competencies[0]?.evidenceExpected).toBe('Eval sets for the organisation');
    expect(draft.notes).toEqual([{ kind: 'renamed', from: 'Retrieval experience', to: 'Retrieval' }]);
    expect(draft.leftOutNonSkill).toBe(false);
  });
});

// QA 1 Jan 2027, R11: dev's log reads "draft failed", InvalidCitation, after two attempts: one quote lost the whole draft.
describe('one quote that is not in the description never loses the whole draft', () => {
  it('keeps every competency whose quote is there', async () => {
    const bad = row('Merchant empathy', 'Notes from merchant calls', 10, 3, 'mandatory', 'words the description lacks');
    const { drafting, prompts } = setup({ ...answer, competencies: [...answer.competencies, bad] });
    const { competencies: kept } = await drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1);
    expect(kept.map((c) => c.name)).toEqual(answer.competencies.map((c) => c.name));
    expect(prompts).toHaveLength(2);
  });

  // SAFETY: mutation check: dropped the `lost` guard -> this test failed (an empty draft, "no competencies stated")
  it('a draft that keeps none fails, never reads as a description that asks for nothing', async () => {
    const bad = row('Merchant empathy', 'Notes from merchant calls', 10, 3, 'mandatory', 'words the description lacks');
    const { drafting } = setup({ ...answer, competencies: [bad], suggestions: [] });
    await expect(drafting.draftCompetencies(workspaceId, input, CATALOGUE_V1)).rejects.toThrow('quote not in source');
  });
});
