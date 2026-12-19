import { BudgetExceeded, createAiClient, fakeProvider, PROPOSE_SKILL_CATEGORIES, type AiProvider } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { SKILL_CATEGORIES, type CatalogueSkill } from '../domain/skills.ts';
import { skillProposing } from './propose-skills.ts';

// Feature: Propose skills from a job description (AIV-P1-558): what it files, and what it never does. Synthetic text only.

const workspaceId = '0190d4a2-0000-7000-8000-000000000558';
const sentence = 'You will fine-tune rerankers on our own relevance data.';
const description = `${sentence} You will call models through AOAI deployments.`;
const input = { jobType: 'ai_llm_engineering', title: 'Search Relevance Engineer', description };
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
    { skill: 'azure_openai', citations: [{ sourceId: 'S1', quote: 'You will call models through AOAI deployments.' }] },
  ],
  proposals: [{ name: 'Reranker fine-tuning', category: 'method', citations: [{ sourceId: 'S1', quote: sentence }] }],
};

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
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue)).toMatchObject({
      matched: ['azure_openai'],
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
      matched: [],
      proposed: 0,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it('files nothing for a key outside the catalogue it was given', async () => {
    const { proposing, proposeSkills } = setup({ ...answer, matches: [{ ...answer.matches[0], skill: 'rust' }] });
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue)).toMatchObject({
      matched: [],
      proposed: 0,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it("matches against the caller's library when given: a private skill can match, the catalogue's own list is not sent", async () => {
    const own = [{ key: 'acme_ranking', name: 'Acme ranking', aliases: ['ARK'] }];
    const { proposing, prompts } = setup({
      matches: [{ skill: 'acme_ranking', citations: [{ sourceId: 'S1', quote: sentence }] }],
      proposals: [],
    });
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue, own)).toMatchObject({
      matched: ['acme_ranking'],
      proposed: 0,
    });
    expect(prompts.join('')).toContain('acme_ranking: Acme ranking (also: ARK)');
    expect(prompts.join('')).not.toContain('azure_openai');
  });

  it("files nothing for a key outside the library it was given, the catalogue's included", async () => {
    const { proposing, proposeSkills } = setup(answer);
    expect(await proposing.proposeFromDescription(workspaceId, input, catalogue, [])).toMatchObject({
      matched: [],
      proposed: 0,
    });
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it('works against a catalogue with no skills yet: only proposals', async () => {
    const { proposing } = setup({ matches: [], proposals: answer.proposals });
    expect(await proposing.proposeFromDescription(workspaceId, input, { version: 3, skills: [] })).toMatchObject({
      matched: [],
      proposed: 1,
    });
  });

  it('lets an outage or a spent budget through, so the caller can say so', async () => {
    const { proposing } = setup(answer, 0);
    await expect(proposing.proposeFromDescription(workspaceId, input, catalogue)).rejects.toThrow(BudgetExceeded);
  });
});

describe('the assistant and the catalogue name the same categories', () => {
  it('PROPOSE_SKILL_CATEGORIES equals SKILL_CATEGORIES', () =>
    expect([...PROPOSE_SKILL_CATEGORIES]).toEqual([...SKILL_CATEGORIES]));
});
