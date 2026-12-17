import { describe, expect, it } from 'vitest';
import {
  definitionInputSchema,
  evidencePolicySchema,
  LibraryError,
  NEVER_ASKED,
  repeatedTemplateEntry,
  assertSafeOverride,
  resolveDefinition,
  templateInputSchema,
  toFields,
  type Levels,
  type PlatformDefinition,
  type WorkspaceFields,
} from './library.ts';

// AIV-P1-559: the inheritance resolver (the ticket's "Deterministic inheritance" table, plus conflicts) and the
// validation of what a workspace posts. Synthetic text only.

const NO_LEVELS: Levels = [null, null, null, null, null];
const platform: PlatformDefinition = {
  name: 'Vector search',
  description: 'A',
  levels: ['L1', 'L2', 'L3', 'L4', 'L5'],
  indicators: ['Shows an index design'],
  negativeIndicators: ['Only names the tool', 'Cannot explain recall'],
  aliases: ['ANN search'],
};
const ws = (patch: Partial<WorkspaceFields>): WorkspaceFields => ({
  mode: 'overrides',
  description: null,
  levels: NO_LEVELS,
  indicators: null,
  negativeIndicators: null,
  aliases: null,
  ...patch,
});

describe('Scenario Outline: Deterministic inheritance', () => {
  it.each([
    ['extends', 'A\n\nB', 'workspace'],
    ['overrides', 'B', 'workspace'],
  ] as const)('%s with description B resolves to %j from the %s', (mode, result, source) => {
    const resolved = resolveDefinition(platform, ws({ mode, description: 'B' }));
    expect(resolved.description).toBe(result);
    expect(resolved.source.description).toBe(source);
  });

  it('no workspace definition resolves to A from the platform', () => {
    const resolved = resolveDefinition(platform, null);
    expect(resolved.description).toBe('A');
    expect(resolved.source).toEqual({
      description: 'platform',
      levels: 'platform',
      indicators: 'platform',
      negativeIndicators: 'platform',
      aliases: 'platform',
    });
  });
});

describe('The resolver', () => {
  it('keeps the platform value for every field the workspace left unset, and says so', () => {
    const resolved = resolveDefinition(platform, ws({ description: 'B' }));
    expect(resolved.levels).toEqual(platform.levels);
    expect(resolved.source).toMatchObject({ description: 'workspace', levels: 'platform', indicators: 'platform' });
  });

  it('overrides one level and extends another, level by level', () => {
    expect(resolveDefinition(platform, ws({ levels: [null, null, 'W3', null, null] })).levels).toEqual([
      'L1',
      'L2',
      'W3',
      'L4',
      'L5',
    ]);
    expect(resolveDefinition(platform, ws({ mode: 'extends', levels: [null, null, 'W3', null, null] })).levels[2]).toBe(
      'L3\n\nW3',
    );
  });

  it('extends appends lists without repeating an entry already there, case aside', () => {
    const resolved = resolveDefinition(
      platform,
      ws({ mode: 'extends', aliases: ['ann search', 'Semantic retrieval'], indicators: ['Tunes recall'] }),
    );
    expect(resolved.aliases).toEqual(['ANN search', 'Semantic retrieval']);
    expect(resolved.indicators).toEqual(['Shows an index design', 'Tunes recall']);
  });

  it('never changes the platform definition', () => {
    const before = structuredClone(platform);
    resolveDefinition(platform, ws({ description: 'B', negativeIndicators: [...platform.negativeIndicators, 'More'] }));
    expect(platform).toEqual(before);
  });

  it('a private definition resolves to its own fields', () => {
    const own = ws({ mode: 'new', description: 'Mine', levels: ['a', 'b', 'c', 'd', 'e'] });
    expect(resolveDefinition(null, own)).toMatchObject({ description: 'Mine', levels: ['a', 'b', 'c', 'd', 'e'] });
  });

  it('refuses an override of a platform definition the catalogue does not hold', () => {
    expect(() => resolveDefinition(null, ws({ description: 'B' }))).toThrow(
      expect.objectContaining({ code: 'platform_not_found' }),
    );
  });
});

describe('Scenario: An override cannot weaken a safety rule', () => {
  it.each([
    ['removes them all', []],
    ['drops one', ['Only names the tool']],
    ['shortens one', ['Only names', 'Cannot explain recall']],
  ])('an override that %s is refused with "Negative indicators cannot be removed"', (_, negativeIndicators) => {
    const attempt = () => assertSafeOverride(platform, ws({ negativeIndicators }));
    expect(attempt).toThrow(LibraryError);
    expect(attempt).toThrow('Negative indicators cannot be removed');
  });

  it('an override that keeps them and adds one is allowed, and so is extending', () => {
    const more = [...platform.negativeIndicators, 'Copies tutorials'];
    expect(() => assertSafeOverride(platform, ws({ negativeIndicators: more }))).not.toThrow();
    expect(resolveDefinition(platform, ws({ negativeIndicators: more })).negativeIndicators).toEqual(more);
    expect(() => assertSafeOverride(platform, ws({ mode: 'extends', negativeIndicators: [] }))).not.toThrow();
    expect(
      resolveDefinition(platform, ws({ mode: 'extends', negativeIndicators: ['Copies tutorials'] })).negativeIndicators,
    ).toEqual(more);
  });

  it('an override that sets no negative indicators keeps the platform ones', () => {
    expect(() => assertSafeOverride(platform, ws({ description: 'B' }))).not.toThrow();
    expect(resolveDefinition(platform, ws({ description: 'B' })).negativeIndicators).toEqual(
      platform.negativeIndicators,
    );
  });

  it('a stored override that lacks a negative indicator the catalogue gained later still shows it', () => {
    expect(resolveDefinition(platform, ws({ negativeIndicators: ['Only names the tool'] })).negativeIndicators).toEqual(
      platform.negativeIndicators,
    );
  });
});

const ok = (input: object) => definitionInputSchema.safeParse(input).success;

describe('What a workspace posts', () => {
  const skill = {
    kind: 'skill',
    mode: 'new',
    packKey: '',
    key: 'northwind_scoring',
    name: 'Northwind scoring rubric',
    category: 'method',
    description: 'Scores a panel interview on the Northwind sheet.',
    levels: ['a', 'b', 'c', 'd', 'e'],
    indicators: null,
    negativeIndicators: null,
    aliases: null,
  };
  it('accepts a private skill with its category and five level descriptions', () => {
    expect(ok(skill)).toBe(true);
  });

  it.each([
    ['a key that is not lower snake case', { key: 'Northwind Scoring' }],
    ['a reserved key', { key: 'other' }],
    ['no category', { category: null }],
    ['a missing level', { levels: ['a', 'b', '', 'd', 'e'] }],
    ['a pack key on a private one', { packKey: 'fintech' }],
    ['negative indicators on a skill', { negativeIndicators: ['x'] }],
    ['a field the form does not have', { extra: 1 }],
  ])('refuses a private skill with %s', (_, patch) => {
    expect(ok({ ...skill, ...patch })).toBe(false);
  });

  it('an override of a platform skill takes no category and may leave levels unset', () => {
    const override = { ...skill, mode: 'overrides', key: 'vector_search', levels: [null, null, null, null, null] };
    expect(ok({ ...override, category: null })).toBe(true);
    expect(ok(override)).toBe(false);
  });

  it('aliases belong to skills and indicators to competencies', () => {
    expect(ok({ ...skill, kind: 'competency', category: null, aliases: [], indicators: [] })).toBe(false);
    expect(ok({ ...skill, kind: 'competency', category: null, indicators: ['Shows it'] })).toBe(true);
  });

  it('toFields keeps null as "not set"', () => {
    const parsed = definitionInputSchema.parse({
      ...skill,
      mode: 'extends',
      levels: ['', null, ' x ', '', ''],
      category: null,
    });
    expect(toFields(parsed).levels).toEqual([null, null, 'x', null, null]);
  });
});

describe('Role templates and the evidence policy', () => {
  const entry = {
    source: 'platform',
    packKey: 'ai_llm',
    key: 'rag design',
    levelNeeded: 4,
    weightPercent: 20,
    type: 'mandatory',
  };
  it('a template needs a name, one to thirty competencies and a seniority that fits its track', () => {
    const base = {
      name: 'Applied AI engineer, Senior',
      seniority: { track: 'individual', level: 'senior' },
      competencies: [entry],
      skills: [],
    };
    expect(templateInputSchema.safeParse(base).success).toBe(true);
    expect(templateInputSchema.safeParse({ ...base, competencies: [] }).success).toBe(false);
    expect(
      templateInputSchema.safeParse({ ...base, seniority: { track: 'individual', level: 'director' } }).success,
    ).toBe(false);
  });

  it('finds an entry listed twice', () => {
    expect(repeatedTemplateEntry({ competencies: [entry, entry] as never, skills: [] })).toBeDefined();
    expect(repeatedTemplateEntry({ competencies: [entry] as never, skills: [] })).toBeUndefined();
  });

  it('the policy always refuses what no workspace may ask for, and one kind is never both asked and refused', () => {
    expect(evidencePolicySchema.parse({ askByDefault: ['cv', 'cv'], neverAsk: [] })).toEqual({
      askByDefault: ['cv'],
      neverAsk: [...NEVER_ASKED],
    });
    expect(evidencePolicySchema.safeParse({ askByDefault: ['cv'], neverAsk: ['cv'] }).success).toBe(false);
    expect(evidencePolicySchema.safeParse({ askByDefault: ['proprietary_code'], neverAsk: [] }).success).toBe(false);
  });
});
