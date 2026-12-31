import { BudgetExceeded, createAiClient, fakeProvider, PROPOSE_SKILL_CATEGORIES, type AiProvider } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { SKILL_CATEGORIES, type CatalogueSkill } from '../domain/skills.ts';
import { skillProposing } from './propose-skills.ts';

// Feature: Propose skills from a job description (AIV-P1-558): what it files, and what it never does. Synthetic text only.

const workspaceId = '0190d4a2-0000-7000-8000-000000000558';
const sentence = 'You will fine-tune rerankers on our own relevance data.';
const description = `${sentence} You will call models through AOAI deployments.`;
const competencies = [
  { name: 'Search relevance', evidenceExpected: 'Rankers tuned on real data' },
  { name: 'Model integration', evidenceExpected: 'Services that call a hosted model' },
];
const input = { jobType: 'ai_llm_engineering', title: 'Search Relevance Engineer', description, competencies };
const LEVELS = { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' };
const skill = (key: string, name: string, aliases: string[], state: CatalogueSkill['state'] = 'published') => ({
  key,
  name,
  category: 'technical' as const,
  description: 'x',
  levels: LEVELS,
  aliases: aliases.map((alias) => ({ alias, context: null })),
  links: [],
  state,
});
const catalogue = {
  version: 4,
  skills: [
    skill('azure_openai', 'Azure OpenAI', ['AOAI']),
    skill('hidden', 'Hidden skill', [], 'draft'),
    skill('gone', 'Gone skill', [], 'archived'),
  ],
};
const answer = {
  matches: [
    {
      skill: 'azure_openai',
      competencies: [2],
      citations: [{ sourceId: 'S1', quote: 'You will call models through AOAI deployments.' }],
    },
  ],
  proposals: [
    {
      name: 'Reranker fine-tuning',
      category: 'method',
      competencies: [1],
      citations: [{ sourceId: 'S1', quote: sentence }],
    },
  ],
  suggestions: [],
};
const keys = (found: { skills: readonly { key: string | null }[] }) => found.skills.map((f) => f.key);

function setup(completion: unknown, budgetLimit = 1_000_000) {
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
  const budget = { spentToday: async () => ({ spent: 0, limit: budgetLimit }), add: async () => undefined };
  const proposeSkills = vi.fn(async (proposals: readonly unknown[]) => proposals.length);
  return {
    proposing: skillProposing(createAiClient({ provider, budget }), { proposeSkills }),
    proposeSkills,
    prompts,
  };
}

describe('Scenario: AI proposals wait for an operator', () => {
  it('files a skill the catalogue lacks with the description sentence it rests on, and returns the matches', async () => {
    const { proposing, proposeSkills } = setup(answer);
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue)).toEqual({
      skills: [
        {
          key: 'azure_openai',
          name: 'Azure OpenAI',
          competencies: ['Model integration'],
          quote: 'You will call models through AOAI deployments.',
        },
        { key: null, name: 'Reranker fine-tuning', competencies: ['Search relevance'], quote: sentence },
      ],
      proposed: 1,
    });
    expect(proposeSkills).toHaveBeenCalledWith([
      { name: 'Reranker fine-tuning', categoryGuess: 'method', excerpt: sentence },
    ]);
  });

  it('sends the offered skills with their aliases, not a draft or an archived one, and only the description', async () => {
    const { proposing, prompts } = setup(answer);
    await proposing.proposeFromDescription(workspaceId, input, catalogue);
    const sent = prompts.join('');
    expect(sent).toContain('azure_openai: Azure OpenAI (also: AOAI)');
    expect(sent).toContain('C1: Search relevance. Evidence that counts: Rankers tuned on real data');
    expect(sent).not.toContain('Hidden skill');
    expect(sent).not.toContain('Gone skill');
    expect(sent).not.toContain(workspaceId);
  });

  // SAFETY: mutation check: the quote check of packages/ai citations.ts always found a span -> this test failed (an invented proposal was filed)
  it('files nothing when the answer cites a sentence the description does not hold', async () => {
    const invented = {
      ...answer,
      proposals: [
        { ...answer.proposals[0], citations: [{ sourceId: 'S1', quote: 'We are the biggest search company.' }] },
      ],
    };
    const { proposing, proposeSkills } = setup(invented);
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue)).toMatchObject({
      skills: [],
      proposed: 0,
      failed: true,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it('files nothing for a key outside the catalogue it was given', async () => {
    const { proposing, proposeSkills } = setup({ ...answer, matches: [{ ...answer.matches[0], skill: 'rust' }] });
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue)).toMatchObject({
      skills: [],
      proposed: 0,
      failed: true,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it("matches against the caller's library when given: a private skill can match, the catalogue's own list is not sent", async () => {
    const own = [{ key: 'acme_ranking', name: 'Acme ranking', aliases: ['ARK'] }];
    const { proposing, prompts } = setup({
      matches: [{ skill: 'acme_ranking', competencies: [1], citations: [{ sourceId: 'S1', quote: sentence }] }],
      proposals: [],
      suggestions: [],
    });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue, own);
    expect(keys(found)).toEqual(['acme_ranking']);
    expect(prompts.join('')).toContain('acme_ranking: Acme ranking (also: ARK)');
    expect(prompts.join('')).not.toContain('azure_openai');
  });

  it("files nothing for a key outside the library it was given, the catalogue's included", async () => {
    const { proposing, proposeSkills } = setup(answer);
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue, [])).toMatchObject({
      skills: [],
      proposed: 0,
      failed: true,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it('works against a catalogue with no skills yet: only proposals', async () => {
    const { proposing } = setup({ matches: [], proposals: answer.proposals, suggestions: [] });
    const found = await proposing.proposeFromDescription(workspaceId, input, { version: 3, skills: [] });
    expect(keys(found)).toEqual([null]);
    expect(found.proposed).toBe(1);
  });

  it('lets an outage or a spent budget through, so the caller can say so', async () => {
    const { proposing } = setup(answer, 0);
    await expect(proposing.proposeFromDescription(workspaceId, input, catalogue)).rejects.toThrow(BudgetExceeded);
  });
});

describe('Scenario: every competency gets its group of skills (AIV-P1-696)', () => {
  it('puts one skill under every competency it serves, once', async () => {
    const { proposing } = setup({ ...answer, matches: [{ ...answer.matches[0], competencies: [1, 2] }] });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.find((f) => f.key === 'azure_openai')?.competencies).toEqual([
      'Search relevance',
      'Model integration',
    ]);
  });

  // AIV-P1-781 (F71): the model placed Python under every competency.
  // SAFETY: mutation check: `needing` returning `served` -> these tests failed
  describe('Scenario: A skill goes only where the work needs it', () => {
    const python = 'You will build models in Python.';
    const explain = 'You will explain results and limits to product managers.';
    const jd = `${python} ${explain}`;
    const at = (quote: string) => ({ quote, start: jd.indexOf(quote), end: jd.indexOf(quote) + quote.length });
    const need = (name: string, evidenceExpected: string, quote: string) => ({
      name,
      evidenceExpected,
      citations: [at(quote)],
    });
    const models = need('Model building', 'Models trained on production data', python);
    const explaining = need('Explaining results', 'A write-up a product manager used', explain);
    const run = async (needs: (typeof models)[], quote = python, text = jd) => {
      const all = {
        matches: [],
        proposals: [
          {
            name: 'Python',
            category: 'technical',
            competencies: needs.map((_, i) => i + 1),
            citations: [{ sourceId: 'S1', quote }],
          },
        ],
        suggestions: [],
      };
      const { proposing } = setup(all);
      return (
        await proposing.proposeFromDescription(
          workspaceId,
          { ...input, description: text, competencies: needs },
          catalogue,
        )
      ).skills;
    };

    it('is attached to the work that cites it, not to explaining results', async () => {
      expect(await run([models, explaining])).toEqual([
        { key: null, name: 'Python', competencies: ['Model building'], quote: python },
      ]);
    });

    it('goes to the competencies whose own words name it, even from one shared line', async () => {
      const own = need('Model building', 'Models built in Python', python);
      expect((await run([own, { ...explaining, citations: [at(python)] }]))[0]?.competencies).toEqual([
        'Model building',
      ]);
    });

    // SAFETY: mutation check: `alone` replaced by `tied` -> this test failed
    it('is offered, not required, where the competencies share the line that names it', async () => {
      const shared = 'Python for building models and for explaining results to product managers.';
      const part = 'Python for building models';
      const cite = (quote: string) => ({
        quote,
        start: shared.indexOf(quote),
        end: shared.indexOf(quote) + quote.length,
      });
      const both = (first: string, second: string) => [
        { ...models, citations: [cite(first)] },
        { ...explaining, citations: [cite(second)] },
      ];
      const offered = [
        { key: null, name: 'Python', competencies: ['Model building', 'Explaining results'], suggested: true },
      ];
      expect(await run(both(shared, shared), shared, shared)).toEqual(offered);
      // Overlapping spans say no more than the same one.
      expect(await run(both(part, shared), shared, shared)).toEqual(offered);
      // A span of its own does: only the work's cites Python.
      expect(await run(both(part, 'explaining results to product managers'), shared, shared)).toEqual([
        { key: null, name: 'Python', competencies: ['Model building'], quote: shared },
      ]);
    });

    it('is offered to pick, not required, when nothing ties it to any of several', async () => {
      const other = need('Judging limits', 'A review of model limits', explain);
      expect(await run([explaining, other])).toEqual([
        { key: null, name: 'Python', competencies: ['Explaining results', 'Judging limits'], suggested: true },
      ]);
    });
  });

  it('tags a proposed name that is a matched skill once per competency, adding only the new competency', async () => {
    const { proposing } = setup({
      ...answer,
      proposals: [{ ...answer.proposals[0], name: 'AOAI', competencies: [1, 2] }],
    });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.map((f) => [f.key, f.competencies])).toEqual([
      ['azure_openai', ['Model integration']],
      ['azure_openai', ['Search relevance']],
    ]);
  });

  it('offers suggestions to pick, the library skill when it knows the name by an alias, and none already stated', async () => {
    const { proposing } = setup({
      ...answer,
      suggestions: [
        { competency: 1, skill: 'Learning to rank' },
        { competency: 1, skill: 'AOAI' },
        { competency: 2, skill: 'AOAI' },
      ],
    });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.filter((f) => f.suggested)).toEqual([
      { key: null, name: 'Learning to rank', competencies: ['Search relevance'], suggested: true },
      { key: 'azure_openai', name: 'Azure OpenAI', competencies: ['Search relevance'], suggested: true },
    ]);
  });

  it('keeps every stated name, more than 8 included', async () => {
    const proposal = answer.proposals[0];
    const many = Array.from({ length: 10 }, (_, i) => ({ ...proposal, name: `Skill ${i + 1}` }));
    const { proposing, proposeSkills } = setup({ ...answer, proposals: many });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.filter((f) => f.key === null)).toHaveLength(10);
    expect(proposeSkills.mock.calls[0]?.[0]).toHaveLength(10);
  });

  // SAFETY: mutation check: quoteOf took citations[0] with no isProxyLine check -> this test failed (the years line was the quote)
  it('never shows a years or degree line as the sentence a skill rests on, and never suggests one', async () => {
    const years = '5+ years of experience with AOAI.';
    const { proposing } = setup({
      ...answer,
      matches: [
        {
          ...answer.matches[0],
          citations: [
            { sourceId: 'S1', quote: years },
            { sourceId: 'S1', quote: 'You will call models through AOAI deployments.' },
          ],
        },
      ],
      proposals: [{ ...answer.proposals[0], citations: [{ sourceId: 'S1', quote: years }] }],
      suggestions: [{ competency: 1, skill: "Bachelor's degree in Computer Science" }],
    });
    const found = await proposing.proposeFromDescription(
      workspaceId,
      { ...input, description: `${description} ${years}` },
      catalogue,
    );
    expect(found.skills.map((f) => f.quote)).toEqual(['You will call models through AOAI deployments.', '']);
    expect(found.skills.some((f) => f.suggested)).toBe(false);
  });

  it('offers a suggestion once per competency, however the model names it', async () => {
    const { proposing } = setup({
      ...answer,
      matches: [],
      suggestions: [
        { competency: 1, skill: 'AOAI' },
        { competency: 1, skill: 'Azure OpenAI' },
        { competency: 1, skill: 'Learning to rank' },
        { competency: 1, skill: 'learning to rank' },
      ],
    });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.filter((f) => f.suggested).map((f) => f.name)).toEqual(['Azure OpenAI', 'Learning to rank']);
  });

  it('shows names, never ids: a catalogue id is its skill, any other id is words (AIV-P1-E23)', async () => {
    const { proposing } = setup({
      ...answer,
      matches: [],
      proposals: [],
      suggestions: [
        { competency: 1, skill: 'azure_openai' },
        { competency: 1, skill: 'post_incident_review' },
      ],
    });
    const found = await proposing.proposeFromDescription(workspaceId, input, catalogue);
    expect(found.skills.map((f) => [f.key, f.name])).toEqual([
      ['azure_openai', 'Azure OpenAI'],
      [null, 'Post incident review'],
    ]);
  });

  it('asks nothing when nothing was drafted', async () => {
    const { proposing, prompts } = setup(answer);
    expect(await proposing.proposeFromDescription(workspaceId, { ...input, competencies: [] }, catalogue)).toEqual({
      skills: [],
      proposed: 0,
    });
    expect(prompts).toEqual([]);
  });
});

describe('the assistant and the catalogue name the same categories', () => {
  it('PROPOSE_SKILL_CATEGORIES equals SKILL_CATEGORIES', () =>
    expect([...PROPOSE_SKILL_CATEGORIES]).toEqual([...SKILL_CATEGORIES]));
});
