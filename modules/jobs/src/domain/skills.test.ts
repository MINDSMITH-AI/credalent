import { describe, expect, it } from 'vitest';
import {
  findSkillDuplicate,
  nearestSkills,
  normaliseAlias,
  repeatedAlias,
  repeatedLink,
  resolveSkill,
  type CatalogueSkill,
} from './skills.ts';

const skill = (
  key: string,
  name: string,
  aliases: CatalogueSkill['aliases'] = [],
  state: CatalogueSkill['state'] = 'published',
) => ({ key, name, aliases, state });

describe('normaliseAlias', () => {
  it.each([
    ['AOAI', 'aoai'],
    ['  A.O.A.I  ', 'a.o.a.i'],
    ['Azure   OpenAI', 'azure openai'],
    ['Azure-OpenAI,', 'azure openai'],
    ['Spring (season planning)', 'spring season planning'],
    ['Node.js.', 'node.js'],
    ['ＬangChain', 'langchain'],
  ])('%s -> %s', (text, expected) => expect(normaliseAlias(text)).toBe(expected));

  it('keeps LangChain.js apart from LangChain, and C++, C# and C apart', () => {
    const all = ['LangChain', 'LangChain.js', 'C', 'C++', 'C#', '.NET', 'NET'].map(normaliseAlias);
    expect(new Set(all).size).toBe(all.length);
  });

  it('keeps Arabic letters and their marks', () => expect(normaliseAlias('الذكاء الاصطناعي')).toBe('الذكاء الاصطناعي'));
});

describe('resolveSkill (Gherkin: aliases resolve to the canonical skill)', () => {
  const skills = [
    skill('azure_openai', 'Azure OpenAI', [{ alias: 'AOAI', context: null }]),
    skill('langchain', 'LangChain'),
    skill('langchain_js', 'LangChain.js'),
    skill('spring_framework', 'Spring Framework', [{ alias: 'Spring', context: 'engineering' }]),
    skill('spring_planning', 'Spring (season planning)', [{ alias: 'Spring', context: 'sales' }]),
  ];

  it.each([
    ['AOAI', 'azure_openai'],
    ['aoai', 'azure_openai'],
    ['azure openai', 'azure_openai'],
    ['LangChain.js', 'langchain_js'],
    ['langchain', 'langchain'],
  ])('%s resolves to %s', (text, key) => expect(resolveSkill(skills, text)).toEqual({ kind: 'resolved', key }));

  it('does not guess an alias two skills share (Gherkin: ambiguous)', () => {
    expect(resolveSkill(skills, 'Spring')).toEqual({
      kind: 'ambiguous',
      keys: ['spring_framework', 'spring_planning'],
    });
  });

  it('resolves a shared alias by context, only when exactly one skill holds it there', () => {
    expect(resolveSkill(skills, 'Spring', 'engineering')).toEqual({ kind: 'resolved', key: 'spring_framework' });
    expect(resolveSkill(skills, 'Spring', 'sales')).toEqual({ kind: 'resolved', key: 'spring_planning' });
    expect(resolveSkill(skills, 'Spring', 'data')).toMatchObject({ kind: 'ambiguous' });
  });

  it('stays ambiguous when two skills hold the alias under the same context', () => {
    const twice = [
      skill('a', 'Alpha', [{ alias: 'Shared', context: 'engineering' }]),
      skill('b', 'Beta', [{ alias: 'Shared', context: 'engineering' }]),
    ];
    expect(resolveSkill(twice, 'Shared', 'engineering')).toMatchObject({ kind: 'ambiguous' });
  });

  it('never finds a draft or an archived skill, and leaves an unknown text unresolved', () => {
    const hidden = [skill('a', 'Alpha', [], 'draft'), skill('b', 'Beta', [], 'archived')];
    expect(resolveSkill(hidden, 'Alpha')).toEqual({ kind: 'unresolved' });
    expect(resolveSkill(hidden, 'Beta')).toEqual({ kind: 'unresolved' });
    expect(resolveSkill(skills, '   ')).toEqual({ kind: 'unresolved' });
    expect(resolveSkill(skills, 'Rust')).toEqual({ kind: 'unresolved' });
  });

  it('finds a deprecated skill', () => {
    expect(resolveSkill([skill('old', 'Old thing', [], 'deprecated')], 'old thing')).toEqual({
      kind: 'resolved',
      key: 'old',
    });
  });
});

describe('links and aliases on one skill', () => {
  it('names a skill linked twice to one competency, whatever the case', () => {
    const links = [
      { packKey: 'payments', competency: 'Ledger' },
      { packKey: null, competency: 'Ledger' },
      { packKey: 'payments', competency: ' ledger ' },
    ];
    expect(repeatedLink(links)).toBe(links[2]);
    expect(repeatedLink(links.slice(0, 2))).toBeUndefined();
  });

  it('names an alias that repeats another or the skill name', () => {
    const a = { alias: 'AOAI', context: null };
    expect(repeatedAlias('Azure OpenAI', [a, { alias: 'aoai', context: 'data' }])).toBeDefined();
    expect(repeatedAlias('Azure OpenAI', [{ alias: 'azure  openai', context: null }])).toBeDefined();
    expect(repeatedAlias('Azure OpenAI', [a, { alias: 'Azure AI', context: null }])).toBeUndefined();
  });
});

describe('findSkillDuplicate (Gherkin: duplicate skill)', () => {
  const skills = [skill('vector_search', 'Vector search', [{ alias: 'ANN search', context: null }])];

  it('finds "Vector Search" and an alias of an existing skill', () => {
    expect(findSkillDuplicate(skills, 'Vector Search', null)?.name).toBe('Vector search');
    expect(findSkillDuplicate(skills, 'ann  search', null)?.key).toBe('vector_search');
  });

  it('ignores the skill itself', () =>
    expect(findSkillDuplicate(skills, 'Vector search', 'vector_search')).toBeUndefined());
});

describe('nearestSkills', () => {
  const skills = [
    skill('vector_search', 'Vector search'),
    skill('reranking', 'Retrieval and reranking', [{ alias: 'Cross-encoder reranking', context: null }]),
    skill('prompt_design', 'Prompt design'),
    skill('old', 'Reranker tuning', [], 'archived'),
  ];

  it('lists the skills sharing words, nearest first, never an archived one', () => {
    expect(nearestSkills(skills, 'Reranker fine-tuning')).toEqual([]);
    expect(nearestSkills(skills, 'Vector search tuning').map((s) => s.key)).toEqual(['vector_search']);
    expect(nearestSkills(skills, 'Reranking').map((s) => s.key)).toEqual(['reranking']);
  });

  it('finds nothing for an empty name', () => expect(nearestSkills(skills, '  ')).toEqual([]));
});
