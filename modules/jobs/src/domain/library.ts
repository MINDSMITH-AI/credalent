// The workspace library (AIV-P1-559, ADR-013 amendment): a workspace's own competencies, skills, role templates and
// evidence policy on top of the platform catalogue. Pure: no database, no clock.
import { z } from 'zod';
import { CATALOGUE_KEY, isOffered, nameKey, type CatalogueVersion } from './catalogue.ts';
import { senioritySchema, type Seniority } from './seniority.ts';
import { SKILL_CATEGORIES } from './skills.ts';

export const DEFINITION_KINDS = ['competency', 'skill'] as const;
export type DefinitionKind = (typeof DEFINITION_KINDS)[number];

/** `extends` adds to the platform definition, `overrides` replaces fields of it (both keep its key), `new` is private. */
export const DEFINITION_MODES = ['extends', 'overrides', 'new'] as const;
export type DefinitionMode = (typeof DEFINITION_MODES)[number];

export type FieldSource = 'platform' | 'workspace';
export const DEFINITION_FIELDS = ['description', 'levels', 'indicators', 'negativeIndicators', 'aliases'] as const;
export type DefinitionField = (typeof DEFINITION_FIELDS)[number];

/** Five level descriptions in level order; a competency published before AIV-P1-557 has no level 2 and 4 (null). */
export type Levels = readonly [string | null, string | null, string | null, string | null, string | null];

/** What the platform catalogue says about one competency or skill, in the shape the resolver reads. */
export type PlatformDefinition = {
  readonly name: string;
  readonly description: string;
  readonly levels: Levels;
  readonly indicators: readonly string[];
  readonly negativeIndicators: readonly string[];
  readonly aliases: readonly string[];
};

/** What a workspace set on a definition: null is "not set", so the platform's value stands (or nothing is added). */
export type WorkspaceFields = {
  readonly mode: DefinitionMode;
  readonly description: string | null;
  readonly levels: Levels;
  readonly indicators: readonly string[] | null;
  readonly negativeIndicators: readonly string[] | null;
  readonly aliases: readonly string[] | null;
};

export type ResolvedDefinition = {
  readonly description: string;
  readonly levels: Levels;
  readonly indicators: readonly string[];
  readonly negativeIndicators: readonly string[];
  readonly aliases: readonly string[];
  /** Where each field came from: `workspace` when the workspace set, replaced or added to it. */
  readonly source: Readonly<Record<DefinitionField, FieldSource>>;
};

const MESSAGES = {
  negative_indicators: 'Negative indicators cannot be removed',
  platform_not_found: 'The platform definition is not in the catalogue',
  key_taken: 'This key is already used',
  invalid: 'The definition is not valid',
  not_found: 'Not found',
  template_ref: 'A competency or skill of the template is not in the catalogue or the library',
  duplicate_name: 'A template with this name exists',
  in_use: 'A role template still uses this definition',
} as const;
export type LibraryErrorCode = keyof typeof MESSAGES;

/** A refused library operation. The message never repeats a refused value (AGENTS.md 1.2). */
export class LibraryError extends Error {
  readonly code: LibraryErrorCode;
  constructor(code: LibraryErrorCode) {
    super(MESSAGES[code]);
    this.name = 'LibraryError';
    this.code = code;
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const appended = (base: readonly string[], more: readonly string[]) => [
  ...base,
  ...more.filter((m) => !base.some((b) => same(b, m))),
];
/**
 * What "extends" makes of two texts: the platform's, a blank line, then the workspace's ("A + B" in the ticket). With
 * only one of them it is that one.
 */
export const joinText = (platform: string | null, workspace: string | null) =>
  platform && workspace ? `${platform}\n\n${workspace}` : (platform ?? workspace ?? '');

const from = (source: FieldSource) => ({
  description: source,
  levels: source,
  indicators: source,
  negativeIndicators: source,
  aliases: source,
});

/**
 * Whether an override keeps every platform negative indicator, verbatim (a shortened one is a removed one). Extending
 * only ever adds.
 */
const keepsNegatives = (platform: PlatformDefinition, ws: WorkspaceFields) =>
  ws.mode !== 'overrides' ||
  ws.negativeIndicators === null ||
  platform.negativeIndicators.every((p) => ws.negativeIndicators?.some((w) => same(w, p)));

/** The save's check: throws `LibraryError('negative_indicators')` for an override that removes or shortens a platform one. */
export function assertSafeOverride(platform: PlatformDefinition, ws: WorkspaceFields): void {
  if (!keepsNegatives(platform, ws)) throw new LibraryError('negative_indicators');
}

/**
 * The definition a workspace sees. One pure function, deterministic: the workspace's field beats the platform's, the
 * platform's stands where the workspace set nothing, and `extends` appends instead of replacing. It never changes the
 * platform definition and always says where each field came from.
 *
 * A safety field is never hidden: the platform's negative indicators are always in the result, even when the catalogue
 * gained one after an override was saved. `assertSafeOverride` refuses the save that would drop one. The catalogue has
 * no claims rule to protect yet.
 */
export function resolveDefinition(platform: PlatformDefinition | null, ws: WorkspaceFields | null): ResolvedDefinition {
  if (!ws) {
    if (!platform) throw new LibraryError('platform_not_found');
    return { ...platform, source: from('platform') };
  }
  if (ws.mode === 'new')
    return {
      description: ws.description ?? '',
      levels: ws.levels,
      indicators: ws.indicators ?? [],
      negativeIndicators: ws.negativeIndicators ?? [],
      aliases: ws.aliases ?? [],
      source: from('workspace'),
    };
  if (!platform) throw new LibraryError('platform_not_found');
  const extending = ws.mode === 'extends';
  const list = (base: readonly string[], set: readonly string[] | null) =>
    set === null ? base : extending ? appended(base, set) : set;
  const levels = platform.levels.map((p, i) => {
    const w = ws.levels[i] ?? null;
    return extending ? joinText(p, w) || null : (w ?? p);
  }) as unknown as Levels;
  return {
    description: extending ? joinText(platform.description, ws.description) : (ws.description ?? platform.description),
    levels,
    indicators: list(platform.indicators, ws.indicators),
    negativeIndicators: appended(platform.negativeIndicators, list(platform.negativeIndicators, ws.negativeIndicators)),
    aliases: list(platform.aliases, ws.aliases),
    source: {
      description: ws.description === null ? 'platform' : 'workspace',
      levels: ws.levels.some((l) => l !== null) ? 'workspace' : 'platform',
      indicators: ws.indicators === null ? 'platform' : 'workspace',
      negativeIndicators: ws.negativeIndicators === null ? 'platform' : 'workspace',
      aliases: ws.aliases === null ? 'platform' : 'workspace',
    },
  };
}

/** Where a definition sits: a platform competency is a pack key and its name's key; a skill is its key (pack ''). */
export type DefinitionRef = { readonly kind: DefinitionKind; readonly packKey: string; readonly key: string };

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null);
const list = (max: number, items: number) => z.array(text(max)).max(items).nullable();
const levelsSchema = z.array(optionalText(600)).length(5);

/** A definition as the form posts it (create), or with `id` as it is saved again: the identity fields then stay as stored. */
export const definitionInputSchema = z
  .strictObject({
    id: z.uuid().optional(),
    kind: z.enum(DEFINITION_KINDS),
    mode: z.enum(DEFINITION_MODES),
    packKey: z.string().max(48),
    key: z.string().trim().min(1).max(120),
    name: text(120),
    category: z.enum(SKILL_CATEGORIES).nullable(),
    description: optionalText(1500),
    levels: levelsSchema,
    indicators: list(300, 20),
    negativeIndicators: list(300, 20),
    aliases: list(120, 20),
  })
  .superRefine((d, ctx) => {
    const bad = (path: string) => ctx.addIssue({ code: 'custom', path: [path], message: 'invalid' });
    if (d.mode === 'new') {
      if (!CATALOGUE_KEY.test(d.key) || ['none', 'several', 'other'].includes(d.key)) bad('key');
      if (d.packKey !== '') bad('packKey');
      if (!d.description) bad('description');
      if (d.levels.some((l) => !l)) bad('levels');
    }
    if (d.kind === 'skill') {
      if (d.mode === 'new' && !d.category) bad('category');
      if (d.mode !== 'new' && d.category) bad('category');
      if (d.indicators || d.negativeIndicators) bad('indicators');
    } else if (d.category || d.aliases) bad('category');
  });
export type DefinitionInput = z.input<typeof definitionInputSchema>;
export type ParsedDefinitionInput = z.output<typeof definitionInputSchema>;

export const toFields = (
  d: Pick<ParsedDefinitionInput, 'mode' | 'description' | 'levels' | 'indicators' | 'negativeIndicators' | 'aliases'>,
): WorkspaceFields => ({
  mode: d.mode,
  description: d.description,
  levels: d.levels as unknown as Levels,
  indicators: d.indicators,
  negativeIndicators: d.negativeIndicators,
  aliases: d.aliases,
});

/** A stored workspace definition. */
export type LibraryDefinition = WorkspaceFields &
  DefinitionRef & {
    readonly id: string;
    readonly name: string;
    readonly category: z.infer<typeof definitionInputSchema>['category'];
    readonly updatedAt: Date;
  };

// ---- Role templates ----------------------------------------------------------------------------------------------

export const TEMPLATE_SOURCES = ['platform', 'workspace'] as const;
const level = z.number().int().min(1).max(5);
const templateCompetency = z.strictObject({
  source: z.enum(TEMPLATE_SOURCES),
  packKey: z.string().max(48),
  key: z.string().min(1).max(120),
  levelNeeded: level,
  weightPercent: z.number().int().min(1).max(100),
  type: z.enum(['mandatory', 'desirable']),
});
const templateSkill = z.strictObject({
  source: z.enum(TEMPLATE_SOURCES),
  key: z.string().min(1).max(120),
  levelNeeded: level,
});
export const TEMPLATE_COMPETENCIES_MAX = 30;
export const TEMPLATE_SKILLS_MAX = 50;

/** A role template as the form posts it: its competencies and skills point at the catalogue or at the library. */
export const templateInputSchema = z.strictObject({
  id: z.uuid().optional(),
  name: text(120),
  seniority: senioritySchema.nullable(),
  competencies: z.array(templateCompetency).min(1).max(TEMPLATE_COMPETENCIES_MAX),
  skills: z.array(templateSkill).max(TEMPLATE_SKILLS_MAX),
});
export type TemplateInput = z.input<typeof templateInputSchema>;
export type ParsedTemplateInput = z.output<typeof templateInputSchema>;
export type TemplateCompetency = z.infer<typeof templateCompetency>;
export type TemplateSkill = z.infer<typeof templateSkill>;

export type RoleTemplate = {
  readonly id: string;
  readonly name: string;
  readonly seniority: Seniority | null;
  readonly competencies: readonly TemplateCompetency[];
  readonly skills: readonly TemplateSkill[];
  readonly updatedAt: Date;
};

/** One entry listed twice in a template, or the first that is. */
export const repeatedTemplateEntry = (input: Pick<ParsedTemplateInput, 'competencies' | 'skills'>) =>
  [
    ...input.competencies.map((c) => `c:${c.source}:${c.packKey}:${c.key}`),
    ...input.skills.map((s) => `s:${s.source}:${s.key}`),
  ].find((id, i, all) => all.indexOf(id) !== i);

// ---- Evidence policy ---------------------------------------------------------------------------------------------

// shortcut: nothing reads the evidence policy yet; evidence requests honour it from AIV-P1-561.

/**
 * The evidence kinds a workspace may ask for or refuse: the evidence module's source kinds (`SOURCE_KINDS`, kept equal
 * by tests/integration/src/workspace-library.test.ts), since a taxonomy of its own would drift from them.
 */
export const POLICY_KINDS = [
  'cv',
  'repository',
  'document',
  'shipped_product',
  'reference_call',
  'portal_submission',
  'interview_note',
  'assessment',
  'portfolio',
  'certification',
] as const;
/** What no workspace may ask for (AIV-P1-561): always part of `neverAsk`, shown locked. */
export const NEVER_ASKED = ['proprietary_code', 'confidential_material'] as const;

export const evidencePolicySchema = z
  .strictObject({
    askByDefault: z.array(z.enum(POLICY_KINDS)).max(POLICY_KINDS.length),
    neverAsk: z.array(z.enum([...POLICY_KINDS, ...NEVER_ASKED])).max(POLICY_KINDS.length + NEVER_ASKED.length),
  })
  .transform((p) => ({
    askByDefault: [...new Set(p.askByDefault)],
    neverAsk: [...new Set([...NEVER_ASKED, ...p.neverAsk])],
  }))
  .refine((p) => !p.askByDefault.some((k) => p.neverAsk.includes(k)), { path: ['askByDefault'] });
export type EvidencePolicyInput = z.input<typeof evidencePolicySchema>;
export type EvidencePolicy = z.output<typeof evidencePolicySchema>;
export const DEFAULT_POLICY: EvidencePolicy = { askByDefault: [], neverAsk: [...NEVER_ASKED] };

// ---- The platform side -------------------------------------------------------------------------------------------

export const asLevels = (l: {
  1: string;
  2?: string | undefined;
  3: string;
  4?: string | undefined;
  5: string;
}): Levels => [l[1], l[2] ?? null, l[3], l[4] ?? null, l[5]];

/**
 * The offered platform entries of a catalogue version as the resolver reads them (archived and draft ones are not
 * offered): skills by key, pack competencies by their pack key and the key of their name. Starter competencies have no
 * definition, so a workspace cannot override one.
 */
export function platformEntries(catalogue: CatalogueVersion) {
  const skills = catalogue.skills.filter(isOffered).map((s) => ({
    ref: { kind: 'skill', packKey: '', key: s.key } as const,
    name: s.name,
    category: s.category,
    packLabel: null,
    definition: {
      name: s.name,
      description: s.description,
      levels: asLevels(s.levels),
      indicators: [],
      negativeIndicators: [],
      aliases: s.aliases.map((a) => a.alias),
    } satisfies PlatformDefinition,
  }));
  const competencies = catalogue.packs.filter(isOffered).flatMap((pack) =>
    pack.competencies.filter(isOffered).map((c) => ({
      ref: { kind: 'competency', packKey: pack.key, key: nameKey(c.name) } as const,
      name: c.name,
      category: null,
      packLabel: pack.label.en,
      definition: {
        name: c.name,
        description: c.meaning,
        levels: asLevels(c.levels),
        indicators: c.indicators,
        negativeIndicators: c.negativeIndicators,
        aliases: [],
      } satisfies PlatformDefinition,
    })),
  );
  return { skills, competencies };
}
export type PlatformEntry = ReturnType<typeof platformEntries>['skills' | 'competencies'][number];
