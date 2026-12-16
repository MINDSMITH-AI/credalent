import { describe, expect, it } from 'vitest';
import type { DraftModel, SkillRow } from './catalogueEditor.ts';
import {
  checkSkill,
  competencyOptions,
  competencyTarget,
  keyFromName,
  newSkillValues,
  skillSave,
  skillValuesFor,
} from './skillForm.ts';

// AIV-P1-558: the skill form's checks and what each button sends. Synthetic text only.
const draft = {
  version: 4,
  revision: 0,
  jobTypes: [],
  jobTypeEntries: [
    {
      key: 'ai_llm',
      label: 'AI and LLM engineering',
      evidence: 'x',
      starters: ['Retrieval and evaluation', 'Cost and reliability'],
      status: 'live',
      dependents: 0,
    },
    { key: 'old', label: 'Old role', evidence: 'x', starters: ['Retired starter'], status: 'archived', dependents: 0 },
    {
      key: 'other',
      label: 'Other role',
      evidence: 'x',
      starters: ['retrieval and evaluation'],
      status: 'live',
      dependents: 0,
    },
  ],
  packs: [
    {
      key: 'payments',
      label: 'Payments',
      status: 'live',
      removable: false,
      dependents: 0,
      competencies: [
        { position: 0, name: 'Ledger', status: 'live' },
        { position: 1, name: 'Gone', status: 'archived' },
      ],
    },
  ],
  regionEntries: [],
  hintEntries: [],
  skillEntries: [],
  familyOptions: [{ key: 'ai_llm', label: 'AI and LLM engineering' }],
  changes: [],
  usage: null,
} as unknown as DraftModel;

const LEVELS = {
  1: 'Names it.',
  2: 'Uses it with help.',
  3: 'Uses it alone.',
  4: 'Leads its use.',
  5: 'Sets the standard.',
};
const filled = {
  ...newSkillValues(),
  key: 'vector_search',
  name: 'Vector search',
  category: 'technical' as const,
  description: 'Finding items by the closeness of their embeddings.',
  levels: LEVELS,
  reason: 'Added for retrieval jobs',
};

describe('competencyOptions', () => {
  it('lists pack competencies and job type starters, not archived ones, a starter named twice once', () => {
    const options = competencyOptions(draft);
    expect(options.map((o) => o.label)).toEqual([
      'AI and LLM engineering · Retrieval and evaluation',
      'AI and LLM engineering · Cost and reliability',
      'Payments · Ledger',
    ]);
    expect(options[2]?.value).toBe(competencyTarget('payments', 'Ledger'));
  });
});

describe('skillSave', () => {
  it('sends an alias with no family as null context and a link by its pack and competency', () => {
    const v = {
      ...filled,
      aliases: [
        { alias: 'ANN search', context: '' },
        { alias: 'Semantic search', context: 'ai_llm' },
      ],
      links: [
        { target: competencyTarget(null, 'Retrieval and evaluation'), importance: 5, role: 'fundamental' as const },
      ],
    };
    expect(skillSave(draft, true, null, v, 'publish')).toMatchObject({
      version: 4,
      revision: 0,
      adding: true,
      key: 'vector_search',
      aliases: [
        { alias: 'ANN search', context: null },
        { alias: 'Semantic search', context: 'ai_llm' },
      ],
      links: [{ packKey: null, competency: 'Retrieval and evaluation', importance: 5, role: 'fundamental' }],
      reason: 'Added for retrieval jobs',
    });
  });

  it('"Add as draft" stores a draft; publishing a draft skill moves it to published; a proposal always publishes', () => {
    expect(skillSave(draft, true, null, filled, 'draft')).toMatchObject({ draft: true });
    expect(skillSave(draft, true, null, filled, 'publish')).not.toHaveProperty('draft');
    expect(skillSave(draft, false, 'draft', filled, 'publish')).toMatchObject({ draft: false });
    expect(skillSave(draft, true, null, filled, 'publish', '0190d4a2-0000-7000-8000-00000000b001')).toMatchObject({
      proposalId: '0190d4a2-0000-7000-8000-00000000b001',
    });
  });

  it('leaves out an empty reason and an empty duplicate reason', () => {
    const sent = skillSave(draft, true, null, { ...filled, reason: '', duplicateReason: ' ' }, 'draft');
    expect(sent).not.toHaveProperty('reason');
    expect(sent).not.toHaveProperty('duplicateReason');
  });
});

describe('checkSkill', () => {
  it('passes a complete skill', () => expect(checkSkill(draft, true, null, filled, 'publish')).toEqual({}));

  it('names the fields to fix: category, description, a level and an unchosen competency row', () => {
    const v = {
      ...filled,
      category: '' as const,
      description: '',
      levels: { ...LEVELS, 4: '' },
      links: [{ target: '', importance: 3, role: 'supporting' as const }],
    };
    expect(checkSkill(draft, true, null, v, 'draft')).toEqual({
      category: true,
      description: true,
      'levels.4': true,
      'links.0': true,
    });
  });

  it('asks for the reason to publish, not to save a draft', () => {
    expect(checkSkill(draft, true, null, { ...filled, reason: '' }, 'publish')).toEqual({ reason: true });
    expect(checkSkill(draft, true, null, { ...filled, reason: '' }, 'draft')).toEqual({});
  });

  it('refuses an alias with no text, naming its row', () => {
    const v = {
      ...filled,
      aliases: [
        { alias: 'ANN search', context: '' },
        { alias: ' ', context: '' },
      ],
    };
    expect(checkSkill(draft, true, null, v, 'publish')).toEqual({ 'aliases.1': true });
  });
});

describe('a saved skill reopens as it was saved', () => {
  it('turns aliases and links back into form rows', () => {
    const row: SkillRow = {
      key: 'vector_search',
      name: 'Vector search',
      category: 'technical',
      description: 'x',
      levels: LEVELS,
      aliases: [
        { alias: 'ANN search', context: null },
        { alias: 'Semantic search', context: 'ai_llm' },
      ],
      links: [{ packKey: 'payments', competency: 'Ledger', importance: 2, role: 'supporting' }],
      status: 'live',
    };
    const v = skillValuesFor(row);
    expect(v.aliases).toEqual([
      { alias: 'ANN search', context: '' },
      { alias: 'Semantic search', context: 'ai_llm' },
    ]);
    expect(v.links).toEqual([{ target: competencyTarget('payments', 'Ledger'), importance: 2, role: 'supporting' }]);
    expect(skillSave(draft, false, 'published', v, 'publish')).toMatchObject({
      aliases: row.aliases,
      links: row.links,
    });
  });
});

describe('keyFromName', () => {
  it('follows the catalogue key rule', () => {
    expect(keyFromName('Reranker fine-tuning')).toBe('reranker_fine_tuning');
    expect(keyFromName('3D search')).toBe('s_3d_search');
    expect(keyFromName('  ')).toBe('');
  });
});
