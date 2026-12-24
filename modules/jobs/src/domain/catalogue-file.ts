import { z } from 'zod';
import { ENTRY_STATES, type CatalogueVersion } from './catalogue.ts';
import { LINK_ROLES, SKILL_CATEGORIES } from './skills.ts';

// The platform catalogue as a file (AIV-P1-567): what Export writes and Import reads, so definitions move between
// environments. One schema serves both, so an exported file is always importable. It holds definitions only: no
// workspace, job or candidate value, and not the operator who published the version. Pure (no I/O).
//
// shortcut: a file carries what the editor's saves take, so Arabic labels, a job type's code anchors and the order of
// entries are not in it (an import keeps the ones the catalogue has); carry them when a screen can edit them.

/** What a file may hold: the whole catalogue or one family of definitions. A kit travels with its competencies and hints. */
export const FILE_SCOPES = ['all', 'families', 'competencies', 'jobTypes', 'skills', 'regions', 'packs'] as const;
export type FileScope = (typeof FILE_SCOPES)[number];
export const FILE_GROUPS = ['families', 'competencies', 'jobTypes', 'skills', 'regions', 'packs'] as const;
export type FileGroup = (typeof FILE_GROUPS)[number];

export const CATALOGUE_FILE_KIND = 'credalent.catalogue';

// Loose on purpose: each save checks its own limits, wording and references, and names the rule it refused. This only
// makes sure the file is a catalogue file. Unknown fields are dropped, so nothing else rides along.
const text = z.string();
// Far above any real catalogue (hundreds of definitions): a file past it is not one, and each changed definition costs
// a save, so the import of a padded file would hold the catalogue's lock for a long time.
const MAX_ENTRIES = 2000;
const state = z.enum(ENTRY_STATES);
const levels = z.object({ 1: text, 2: text.optional(), 3: text, 4: text.optional(), 5: text });
const fiveLevels = z.object({ 1: text, 2: text, 3: text, 4: text, 5: text });
const keyed = { key: text, label: text, state };
const competency = {
  name: text,
  meaning: text,
  evidence: text,
  levels,
  indicators: z.array(text),
  negativeIndicators: z.array(text),
  appliesTo: z.array(text),
  levelNeeded: z.number(),
  state,
};

const groups = {
  families: z.array(z.object(keyed)).max(MAX_ENTRIES),
  competencies: z
    .array(
      z.object({
        key: text,
        name: text,
        meaning: text,
        evidence: text,
        levels: fiveLevels,
        indicators: z.array(text),
        negativeIndicators: z.array(text),
        state,
      }),
    )
    .max(MAX_ENTRIES),
  jobTypes: z
    .array(
      z.object({
        key: text,
        label: text,
        evidence: text,
        family: text.nullable(),
        defaults: z.array(
          z.object({
            competency: text,
            weightPercent: z.number(),
            levelNeeded: z.number(),
            type: z.enum(['mandatory', 'desirable']),
          }),
        ),
        state,
      }),
    )
    .max(MAX_ENTRIES),
  skills: z
    .array(
      z.object({
        key: text,
        name: text,
        category: z.enum(SKILL_CATEGORIES),
        description: text,
        levels: fiveLevels,
        aliases: z.array(z.object({ alias: text, context: text.nullable() })),
        links: z.array(
          z.object({ packKey: text.nullable(), competency: text, importance: z.number(), role: z.enum(LINK_ROLES) }),
        ),
        state,
      }),
    )
    .max(MAX_ENTRIES),
  regions: z.array(z.object(keyed)).max(MAX_ENTRIES),
  packs: z
    .array(
      z.object({
        ...keyed,
        competencies: z.array(z.object({ ...competency, core: z.array(text) })).max(MAX_ENTRIES),
        hints: z.array(z.object({ ...competency, region: text })).max(MAX_ENTRIES),
      }),
    )
    .max(MAX_ENTRIES),
};

export const catalogueFileSchema = z.object({
  kind: z.literal(CATALOGUE_FILE_KIND),
  /** The catalogue version the file was exported from. */
  version: z.int().min(1),
  scope: z.enum(FILE_SCOPES),
  families: groups.families.optional(),
  competencies: groups.competencies.optional(),
  jobTypes: groups.jobTypes.optional(),
  skills: groups.skills.optional(),
  regions: groups.regions.optional(),
  packs: groups.packs.optional(),
});
export type CatalogueFile = z.infer<typeof catalogueFileSchema>;

type Source = Pick<CatalogueVersion, 'version' | FileGroup>;

/** The catalogue version as a file of `scope`. Built through the schema, so its fields come in one fixed order. */
export function catalogueFile(source: Source, scope: FileScope): CatalogueFile {
  const all = {
    families: source.families.map((f) => ({ key: f.key, label: f.label.en, state: f.state })),
    competencies: source.competencies.map((c) => ({ ...c, levels: { ...c.levels } })),
    jobTypes: source.jobTypes.map((t) => ({
      key: t.key,
      label: t.label.en,
      evidence: t.evidence.en,
      family: t.family,
      defaults: t.defaults.map((d) => ({ ...d })),
      state: t.state,
    })),
    skills: source.skills.map((k) => ({
      ...k,
      levels: { ...k.levels },
      aliases: k.aliases.map((a) => ({ ...a })),
      links: k.links.map((l) => ({ ...l })),
    })),
    regions: source.regions.map((r) => ({ key: r.key, label: r.label.en, state: r.state })),
    packs: source.packs.map((p) => ({
      key: p.key,
      label: p.label.en,
      state: p.state,
      competencies: p.competencies.map((c) => ({ ...c, levels: { ...c.levels } })),
      hints: p.hints.map((h) => ({ ...h, levels: { ...h.levels } })),
    })),
  };
  return catalogueFileSchema.parse({
    kind: CATALOGUE_FILE_KIND,
    version: source.version,
    scope,
    ...(scope === 'all' ? all : { [scope]: all[scope] }),
  });
}

/** Where a file failed the schema, for the operator: "skills[3].levels.2: expected string". Never the value. */
export const fileProblem = (error: z.ZodError): string => {
  const [issue] = error.issues;
  if (!issue) return '';
  const path = issue.path.reduce<string>(
    (at, part) => (typeof part === 'number' ? `${at}[${part}]` : at ? `${at}.${String(part)}` : String(part)),
    '',
  );
  return path ? `${path}: ${issue.message}` : issue.message;
};
