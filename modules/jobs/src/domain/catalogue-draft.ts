// Editing a catalogue draft (ADR-013 points 3, 5, 6 and 11): the shapes the editor reads and the rules every save
// checks. Pure: no database, no clock.
import { z } from 'zod';
import {
  CATALOGUE_KEY,
  ENTRY_STATES,
  isArchived,
  isOffered,
  nameKey,
  type EntryState,
  type CatalogueCompetency,
  type CatalogueFamily,
  type CatalogueHint,
  type CatalogueJobType,
  type CataloguePack,
  type CatalogueVersion,
  type PlatformCompetency,
} from './catalogue.ts';
import {
  findSkillDuplicate,
  IMPORTANCE_LEVELS,
  LINK_ROLES,
  SKILL_CATEGORIES,
  repeatedAlias,
  repeatedLink,
  type CatalogueSkill,
} from './skills.ts';

/**
 * A pack competency as the editor sees it: its position in the pack, which a draft copies, so it names the entry.
 * shortcut: position is both order and identity; a reorder feature must add a stable entry id first.
 */
export type EditorCompetency = CatalogueCompetency & { readonly position: number };
/** A regional hint with its position among the pack's hints for its region (the same shortcut as competencies). */
export type EditorHint = CatalogueHint & { readonly position: number };
export type EditorPack = Omit<CataloguePack, 'competencies' | 'hints'> & {
  readonly competencies: readonly EditorCompetency[];
  readonly hints: readonly EditorHint[];
};
export type EditorVersion = Omit<CatalogueVersion, 'packs'> & { readonly packs: readonly EditorPack[] };
/** The open draft: its entries, its revision, who saved it last (an operator's opaque id) and when (opened, if never saved). */
export type CatalogueDraft = EditorVersion & {
  readonly revision: number;
  readonly revisedBy: string | null;
  readonly revisedAt: Date;
};
/** What `/ops/master-data` reads: the latest published version, and the open draft or null. */
export type CatalogueEditorView = { readonly published: EditorVersion; readonly draft: CatalogueDraft | null };

/** The status word an entry shows in the editor (operator-console.md, catalogue editor layout). */
export type EntryStatus = 'live' | 'changed' | 'new' | 'draft' | 'deprecated' | 'archived';

const status = <T>(draft: T & { state: EntryState }, published: T | undefined): EntryStatus => {
  if (draft.state === 'archived' || draft.state === 'deprecated' || draft.state === 'draft') return draft.state;
  if (!published) return 'new';
  return JSON.stringify(published) === JSON.stringify(draft) ? 'live' : 'changed';
};

export const packStatus = (published: EditorVersion, pack: EditorPack): EntryStatus => {
  const before = published.packs.find((p) => p.key === pack.key);
  return status(
    { key: pack.key, label: pack.label, state: pack.state },
    before && {
      key: before.key,
      label: before.label,
      state: before.state,
    },
  );
};

export const competencyStatus = (published: EditorVersion, packKey: string, c: EditorCompetency): EntryStatus =>
  status(
    c,
    published.packs.find((p) => p.key === packKey)?.competencies.find((b) => b.position === c.position),
  );

const publishedHint = (published: EditorVersion, packKey: string, region: string, position: number) =>
  published.packs.find((p) => p.key === packKey)?.hints.find((h) => h.region === region && h.position === position);

/** Whether a region is new in this draft, so it is removed rather than retired and its key may still change. */
export const isRegionNewInDraft = (published: EditorVersion, key: string) =>
  !published.regions.some((r) => r.key === key);

/** Whether a regional hint is new in this draft, so it is removed rather than retired. */
export const isHintNewInDraft = (published: EditorVersion, packKey: string, region: string, position: number) =>
  !publishedHint(published, packKey, region, position);
/** A job type's status: by key, its position not compared (order is not content). */
export const jobTypeStatus = (published: EditorVersion, jobType: CatalogueJobType): EntryStatus =>
  status(
    jobType,
    published.jobTypes.find((t) => t.key === jobType.key),
  );

/**
 * The draft's job type keys in their new order with `key` placed at `position` of the offered (not retired) list:
 * before the offered job type now there, or last. Retired ones keep their place among the rest.
 */
export function placeJobType(jobTypes: readonly CatalogueJobType[], key: string, position: number): string[] {
  const rest = jobTypes.filter((t) => t.key !== key);
  const before = rest.filter(isOffered)[position];
  const at = before ? rest.indexOf(before) : rest.length;
  return [...rest.slice(0, at).map((t) => t.key), key, ...rest.slice(at).map((t) => t.key)];
}

/** Whether a draft entry may be removed: it is new in this draft. Anything a published version holds is retired. */
export const isNewInDraft = (published: EditorVersion, packKey: string, position?: number): boolean => {
  const pack = published.packs.find((p) => p.key === packKey);
  return position === undefined ? !pack : !pack?.competencies.some((c) => c.position === position);
};

/** Default suggestions per job type in one pack (ADR-013 point 1, AIV-P2-045). */
export const CORE_LIMIT = 4;

const RESERVED_KEYS = ['none', 'several', 'other'];
const key = z
  .string()
  .regex(CATALOGUE_KEY)
  .refine((k) => !RESERVED_KEYS.includes(k));
// A region key may be two letters ("eu"), unlike the other catalogue keys (migration 0023, AIV-P2-059).
const regionKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,47}$/)
  .refine((k) => !RESERVED_KEYS.includes(k));
const filled = (max: number) => z.string().trim().min(1).max(max);
// Every save names the draft (its version) and the revision it read: a save made on a discarded draft, or before
// another operator's save, is refused as stale.
const base = { version: z.int().min(2), revision: z.int().min(0) };
// A new entry may start as a draft (not offered until published); `draft: false` on a draft entry publishes it in the
// same save. `duplicateReason` lets a save through that looks like an existing entry (AIV-P1-555); `reason` is the
// version's publish reason (AIV-P1-568), the live save's default when absent.
const added = {
  draft: z.boolean().optional(),
  duplicateReason: z.string().trim().min(10).max(500).optional(),
  reason: z.string().trim().min(10).max(500).optional(),
};

/** Add a pack (`previousKey` null) or edit one: its key (only while it is new in the draft) and English label. */
export const draftPackSchema = z.strictObject({
  ...base,
  ...added,
  previousKey: key.nullable(),
  key,
  label: filled(120),
});
export type DraftPackInput = z.infer<typeof draftPackSchema>;

/**
 * Add a competency to a pack (`position` null) or edit one. Evidence may arrive empty so the fairness check can name it;
 * type is always desirable and not part of the input (ADR-013 point 11).
 */
/** Links one skill may hold: a competency editor refuses the link that would pass it, so the skill stays saveable. */
export const MAX_SKILL_LINKS = 30;

/** The skills linked to a competency as its editor saves them: importance 1 to 5, Core or Supporting (AIV-P1-683). */
const linkedSkills = z
  .array(
    z.strictObject({
      skill: key,
      importance: z.int().min(IMPORTANCE_LEVELS[0]).max(IMPORTANCE_LEVELS[4]),
      role: z.enum(LINK_ROLES),
    }),
  )
  .max(50);

export const draftCompetencySchema = z.strictObject({
  ...base,
  ...added,
  packKey: key,
  position: z.int().min(0).nullable(),
  name: filled(200),
  meaning: filled(1000),
  evidence: z.string().trim().max(1000),
  // Every save gives all five levels; versions published before AIV-P1-557 stay readable with 2 and 4 absent.
  // shortcut: five levels are required on every save but not checked at publish, because a publish copies older rows that
  // hold levels 1, 3 and 5 only and a publish check would block every save; once every live row has five, add the check.
  levels: z.strictObject({ 1: filled(500), 2: filled(500), 3: filled(500), 4: filled(500), 5: filled(500) }),
  indicators: z.array(filled(200)).max(10).default([]),
  negativeIndicators: z.array(filled(200)).max(10).default([]),
  appliesTo: z.array(key).min(1).max(50),
  core: z.array(key).max(50),
  levelNeeded: z.union([z.literal(2), z.literal(3)]),
  // The kit competency editor sends its links and they replace the stored ones (AIV-P1-686); left out, a save keeps them.
  skills: linkedSkills.optional(),
});
export type DraftCompetencyInput = z.infer<typeof draftCompetencySchema>;

/** Default competencies a job type may hold: the rubric's own limit (AIV-P1-004). */
export const MAX_DEFAULTS = 10;

/**
 * Add a job type (`adding`) or edit its English label, evidence text and default competencies, and place it at
 * `position` of the Add a job list (0 is first). Its key never changes (ADR-013 point 5). The defaults are catalogue
 * competencies by key, each once, with weights that total 100 (`weights_total`); "mandatory" is a suggestion the
 * recruiter edits and the hiring owner approves (ADR-013 amendment, 19 Dec 2026).
 */
export const draftJobTypeSchema = z.strictObject({
  ...base,
  ...added,
  adding: z.boolean(),
  key,
  label: filled(120),
  evidence: filled(1000),
  competencies: z
    .array(
      z.strictObject({
        competency: key,
        weightPercent: z.int().min(1).max(100),
        levelNeeded: z.int().min(1).max(5),
        type: z.enum(['mandatory', 'desirable']),
      }),
    )
    .min(1)
    .max(MAX_DEFAULTS),
  position: z.int().min(0).max(500),
  /** The family it is a role in (AIV-P1-556); left out keeps the one it has (none for a new job type). */
  family: key.optional(),
});
export type DraftJobTypeInput = z.infer<typeof draftJobTypeSchema>;

/**
 * Add a regional hint to a pack's region (`position` null) or edit one (AIV-P2-046): the competency's fields without
 * core. Strict, so a request that sends `type` (say "mandatory") is refused (ADR-013 point 11).
 */
export const draftHintSchema = draftCompetencySchema.omit({ core: true }).extend({ region: regionKey });
export type DraftHintInput = z.infer<typeof draftHintSchema>;

/**
 * Add a region (`previousKey` null) or edit one (AIV-P2-059): its key (only while it is new in the draft) and English
 * label. A region is a market whose rules a candidate can show skill in, never where someone lives or is from.
 */
export const draftRegionSchema = z.strictObject({
  ...base,
  ...added,
  previousKey: regionKey.nullable(),
  key: regionKey,
  label: filled(120),
});
export type DraftRegionInput = z.infer<typeof draftRegionSchema>;

/** Add a job family (`adding`) or edit its English label (AIV-P1-556). Its key never changes (ADR-013 point 5). */
export const draftFamilySchema = z.strictObject({ ...base, ...added, adding: z.boolean(), key, label: filled(120) });
export type DraftFamilyInput = z.infer<typeof draftFamilySchema>;

/** Place a job type, as a role, in a family (AIV-P1-556). */
export const draftRoleFamilySchema = z.strictObject({ ...base, jobTypeKey: key, family: key });
export type DraftRoleFamilyInput = z.infer<typeof draftRoleFamilySchema>;

/**
 * Add a skill (`adding`) or edit one, with its aliases and its links to competencies in the same save (AIV-P1-558). Its
 * key never changes (ADR-013 point 5). `proposalId` marks the review-queue proposal this save approves.
 */
export const draftSkillSchema = z
  .strictObject({
    ...base,
    ...added,
    adding: z.boolean(),
    key,
    name: filled(120),
    category: z.enum(SKILL_CATEGORIES),
    description: filled(1000),
    levels: z.strictObject({ 1: filled(500), 2: filled(500), 3: filled(500), 4: filled(500), 5: filled(500) }),
    aliases: z.array(z.strictObject({ alias: filled(120), context: key.nullable() })).max(30),
    links: z
      .array(
        z.strictObject({
          packKey: key.nullable(),
          competency: filled(200),
          importance: z.int().min(IMPORTANCE_LEVELS[0]).max(IMPORTANCE_LEVELS[4]),
          role: z.enum(LINK_ROLES),
        }),
      )
      .max(MAX_SKILL_LINKS),
    proposalId: z.uuid().optional(),
  })
  // Approving a proposal publishes the skill (nothing proposed is offered before) and needs the operator's reason.
  .refine((v) => !v.proposalId || v.draft !== true, { path: ['draft'] })
  .refine((v) => !v.proposalId || v.reason !== undefined, { path: ['reason'] });
export type DraftSkillInput = z.infer<typeof draftSkillSchema>;

/**
 * Add a platform competency (`adding`) or edit one, with the skills linked to it in the same save. Its key never
 * changes (ADR-013 point 5); its name is unique among platform competencies, since job types and skill links name it.
 */
export const draftPlatformCompetencySchema = z.strictObject({
  ...base,
  ...added,
  adding: z.boolean(),
  key,
  name: filled(200),
  meaning: filled(1000),
  evidence: filled(1000),
  levels: z.strictObject({ 1: filled(500), 2: filled(500), 3: filled(500), 4: filled(500), 5: filled(500) }),
  indicators: z.array(filled(200)).max(10).default([]),
  negativeIndicators: z.array(filled(200)).max(10).default([]),
  skills: linkedSkills,
});
export type DraftPlatformCompetencyInput = z.infer<typeof draftPlatformCompetencySchema>;

/** Merge a review-queue proposal into a skill: the proposed name becomes the skill's alias (AIV-P1-558). */
export const addSkillAliasSchema = z.strictObject({
  ...base,
  reason: z.string().trim().min(10).max(500),
  skillKey: key,
  proposalId: z.uuid(),
});
export type AddSkillAliasInput = z.infer<typeof addSkillAliasSchema>;

/** A skill's status: by key, compared whole with its aliases and links (AIV-P1-558). */
export const skillStatus = (published: EditorVersion, skill: CatalogueSkill): EntryStatus =>
  status(
    skill,
    published.skills.find((s) => s.key === skill.key),
  );

/** A platform competency's status: by key, compared whole (AIV-P1-683). */
export const platformCompetencyStatus = (published: EditorVersion, competency: PlatformCompetency): EntryStatus =>
  status(
    competency,
    published.competencies.find((c) => c.key === competency.key),
  );

/** A family's status: by key, its label compared (AIV-P1-556). */
export const familyStatus = (published: EditorVersion, family: CatalogueFamily): EntryStatus =>
  status(
    family,
    published.families.find((f) => f.key === family.key),
  );

/** "Publish version N" (AIV-P2-049): the draft as the page showed it and the operator's reason, at least 10 characters. */
export const publishDraftSchema = z.strictObject({ ...base, reason: z.string().trim().min(10).max(500) });
export type PublishDraftInput = z.infer<typeof publishDraftSchema>;

/** "Discard draft" (AIV-P2-049): the draft as the page showed it, so a discard never deletes edits it did not show. */
export const discardDraftSchema = z.strictObject(base);
export type DiscardDraftInput = z.infer<typeof discardDraftSchema>;

/** An entry of any kind, by its address, with `extra` fields: the shape of a retire and of a state change. */
const entryOf = <E extends z.ZodRawShape>(extra: E) =>
  z.discriminatedUnion('entry', [
    z.strictObject({ ...base, ...extra, entry: z.literal('pack'), packKey: key }),
    z.strictObject({ ...base, ...extra, entry: z.literal('competency'), packKey: key, position: z.int().min(0) }),
    z.strictObject({
      ...base,
      ...extra,
      entry: z.literal('regionalHint'),
      packKey: key,
      region: regionKey,
      position: z.int().min(0),
    }),
    z.strictObject({ ...base, ...extra, entry: z.literal('jobType'), jobTypeKey: key }),
    z.strictObject({ ...base, ...extra, entry: z.literal('region'), region: regionKey }),
  ]);

/** Retire an entry, or remove it when it is new in the draft. One shape per entry kind. */
export const retireEntrySchema = entryOf({});
export type RetireEntryInput = z.infer<typeof retireEntrySchema>;

const stateChange = { to: z.enum(ENTRY_STATES), reason: z.string().trim().min(10).max(500) };
/**
 * Move an entry to another lifecycle state with the operator's reason (AIV-P1-555), at least 10 characters. A family
 * (AIV-P1-556) and a skill (AIV-P1-558) only move state: they are never retired the old way.
 */
export const entryStateSchema = z.discriminatedUnion('entry', [
  ...entryOf(stateChange).options,
  z.strictObject({ ...base, ...stateChange, entry: z.literal('family'), family: key }),
  z.strictObject({ ...base, ...stateChange, entry: z.literal('skill'), skill: key }),
  z.strictObject({ ...base, ...stateChange, entry: z.literal('platformCompetency'), competency: key }),
]);
export type EntryStateInput = z.infer<typeof entryStateSchema>;

/**
 * Looks for another entry whose name reads the same without case or extra spaces; `self` is the entry being edited. An
 * entry with aliases (a skill, AIV-P1-558) matches on those too, compared by `same` (the skill's `normaliseAlias`).
 */
export const findDuplicate = <
  E extends { readonly id: string; readonly name: string; readonly aliases?: readonly string[] },
>(
  existing: readonly E[],
  name: string,
  self: string | null,
  same: (text: string) => string = nameKey,
): E | undefined =>
  existing.find(
    (e) => e.id !== self && [e.name, ...(e.aliases ?? [])].some((candidate) => same(candidate) === same(name)),
  );

/** Why a save was refused; `field` is the form field the message goes under. Never the refused text (AGENTS.md 1.2). */
export const CATALOGUE_ERROR_CODES = [
  'no_draft',
  'draft_open',
  'stale',
  'not_found',
  'key_taken',
  'key_fixed',
  'pack_retired',
  'entry_retired',
  'bad_state',
  'duplicate',
  'job_type',
  'job_type_in_use',
  'family',
  'alias_taken',
  'link_twice',
  'link_target',
  'link_limit',
  'core_not_applied',
  'core_limit',
  'evidence_required',
  'eval_running',
  'eval_required',
  'no_changes',
  'code_anchors',
  'weights_total',
  'competency_in_use',
  'name_taken',
  'restore_family',
  'restore_kit',
  'default_competency',
  'live_duplicate',
  'fairness_employer',
  'fairness_origin',
  'fairness_residency',
  'fairness_region',
] as const;
export type CatalogueErrorCode = (typeof CATALOGUE_ERROR_CODES)[number];
export type CatalogueField =
  | 'key'
  | 'label'
  | 'name'
  | 'meaning'
  | 'evidence'
  | 'appliesTo'
  | 'core'
  | 'starters'
  | 'description'
  | 'aliases'
  | 'links'
  | 'competencies'
  | 'skills';

/** A refusal of a draft save. The message names the code only, never what was typed. */
export class CatalogueError extends Error {
  readonly code: CatalogueErrorCode;
  readonly field: CatalogueField | undefined;
  /** For `stale`: the operator who saved the draft last, by opaque id. */
  readonly by: string | null;
  /** For `duplicate`: the existing entry's name (catalogue data, never what was typed). */
  readonly duplicateOf: string | null;
  /** For `duplicate` of a pack competency: the key of the kit it is in (an id has no colon, so the id's head is the kit). */
  readonly duplicateIn: string | null;
  /** For a refused restore or publish: the name of the family, competency, kit or skill in the way (catalogue data). */
  readonly blockedBy: string | null;
  constructor(
    code: CatalogueErrorCode,
    detail: {
      field?: CatalogueField;
      by?: string | null;
      duplicateOf?: string;
      duplicateIn?: string;
      blockedBy?: string;
    } = {},
  ) {
    super(`Catalogue draft: ${code}`);
    this.name = 'CatalogueError';
    this.code = code;
    this.field = detail.field;
    this.by = detail.by ?? null;
    this.duplicateOf = detail.duplicateOf ?? null;
    this.duplicateIn = detail.duplicateIn ?? null;
    this.blockedBy = detail.blockedBy ?? null;
  }
}

/**
 * What an entry rests on, checked when it is restored from the archive and again when it is published (AIV-P2-244),
 * since a state change runs none of the form's checks: a job type's family and default competencies, a kit
 * competency's kit and the core limit, and that no live skill reads the same as a skill being published. A restore lets
 * the family and a default be drafts (restored first); a publish needs both offered.
 */
export function assertStands(
  draft: EditorVersion,
  entry: { entry: string; jobTypeKey?: string; packKey?: string; position?: number; skill?: string },
  to: EntryState,
) {
  if (entry.entry === 'jobType') {
    const jobType = draft.jobTypes.find((t) => t.key === entry.jobTypeKey);
    const family = draft.families.find((f) => f.key === jobType?.family);
    const unusable = (e: { state: EntryState }) => (to === 'published' ? !isOffered(e) : isArchived(e));
    if (family && unusable(family)) throw new CatalogueError('restore_family', { blockedBy: family.label.en });
    for (const { competency } of jobType?.defaults ?? []) {
      const found = draft.competencies.find((c) => c.key === competency);
      if (!found || unusable(found))
        throw new CatalogueError('default_competency', { blockedBy: found?.name ?? competency });
    }
  } else if (entry.entry === 'competency') {
    const pack = draft.packs.find((p) => p.key === entry.packKey);
    if (pack && isArchived(pack)) throw new CatalogueError('restore_kit', { blockedBy: pack.label.en });
    const own = pack?.competencies.find((c) => c.position === entry.position);
    // Skill links name a kit competency by its kit and name, and no index backs it: an archived twin stays archived.
    if (
      own &&
      pack?.competencies.some(
        (c) => !isArchived(c) && c.position !== own.position && nameKey(c.name) === nameKey(own.name),
      )
    )
      throw new CatalogueError('name_taken');
    const others = pack?.competencies.filter((c) => isOffered(c) && c.position !== entry.position) ?? [];
    const core = own?.core ?? [];
    if (core.some((t) => others.filter((c) => c.core.includes(t)).length >= CORE_LIMIT))
      throw new CatalogueError('core_limit');
  } else if (entry.entry === 'skill' && to === 'published') {
    const skill = draft.skills.find((k) => k.key === entry.skill);
    // shortcut: its name only, not its own aliases; `resolveSkill` answers `ambiguous` and never guesses.
    const other = skill && findSkillDuplicate(draft.skills.filter(isOffered), skill.name, skill.key);
    if (other) throw new CatalogueError('live_duplicate', { blockedBy: other.name });
  }
}

/*
 * Fairness on save (ADR-013 point 11, epic #290): a competency is a skill shown with evidence, never an employer, a
 * nationality, a region of origin, a residency or "worked at X". Whole words and phrases only, never substrings, so
 * "National digital identity sign-in", "international card payments" and "cloud-native" pass.
 * shortcut: the country and employer lists are short; extend them when an operator finds a gap (each addition must
 * keep the version 1 test passing).
 */
export const COUNTRIES = [
  'uae',
  'emirates',
  'emirati',
  'ksa',
  'saudi',
  'saudi arabia',
  'qatar',
  'qatari',
  'kuwait',
  'kuwaiti',
  'oman',
  'omani',
  'bahrain',
  'bahraini',
  'gcc',
  'india',
  'indian',
  'pakistan',
  'pakistani',
  'egypt',
  'egyptian',
  'jordan',
  'jordanian',
  'lebanon',
  'lebanese',
  'syria',
  'syrian',
  'philippines',
  'filipino',
  'bangladesh',
  'bangladeshi',
  'sri lanka',
  'sri lankan',
  'nepal',
  'nepali',
  'uk',
  'british',
  'usa',
  'american',
  'europe',
  'european',
  'africa',
  'african',
  'arab',
].join('|');
const EMPLOYERS = [
  'aramco',
  'adnoc',
  'etisalat',
  'careem',
  'talabat',
  'mckinsey',
  'deloitte',
  'pwc',
  'kpmg',
  'accenture',
  'infosys',
  'wipro',
  'goldman sachs',
  'big four',
].join('|');

const RULES: readonly (readonly [RegExp, 'employer' | 'origin'])[] = [
  [/\bworked at\b/i, 'employer'],
  [/\byears at\b/i, 'employer'],
  // A listed employer, "Ex-Careem" included; a bare "ex-" is not a rule ("ex-dividend" and "ex-ante" are skills).
  [new RegExp(`\\b(?:${EMPLOYERS})\\b`, 'i'), 'employer'],
  [/\bnationals\b/i, 'origin'],
  [new RegExp(`\\b(?:${COUNTRIES}) nationals?\\b`, 'i'), 'origin'],
  [/\bcitizens?(?:hip)?\b/i, 'origin'],
  [/\bnative speakers?\b/i, 'origin'],
  [/\bresidents? of\b/i, 'origin'],
  [/\bresidence visa\b/i, 'origin'],
  [/\bborn in\b/i, 'origin'],
  [new RegExp(`\\bfrom (?:the )?(?:${COUNTRIES})\\b`, 'i'), 'origin'],
];

/** The fairness rule `text` breaks, or null. */
export const fairnessRule = (text: string): 'employer' | 'origin' | null =>
  RULES.find(([pattern]) => pattern.test(text))?.[1] ?? null;

/** Throws the refusal the form shows: evidence first, then the name, then the meaning. */
export function assertFairCompetency({
  name,
  meaning,
  evidence,
}: Pick<DraftCompetencyInput, 'name' | 'meaning' | 'evidence'>) {
  if (!evidence.trim()) throw new CatalogueError('evidence_required', { field: 'evidence' });
  for (const field of ['name', 'meaning'] as const) {
    const rule = fairnessRule(field === 'name' ? name : meaning);
    if (rule) throw new CatalogueError(rule === 'employer' ? 'fairness_employer' : 'fairness_origin', { field });
  }
}

/**
 * The names of a job type's default competencies, in order, after the checks: weights total 100, each competency once,
 * and each one a platform competency of the draft that is offered (not a draft and not archived).
 */
export function defaultNames(draft: EditorVersion, defaults: DraftJobTypeInput['competencies']): string[] {
  if (defaults.reduce((sum, d) => sum + d.weightPercent, 0) !== 100)
    throw new CatalogueError('weights_total', { field: 'competencies' });
  if (new Set(defaults.map((d) => d.competency)).size !== defaults.length)
    throw new CatalogueError('link_twice', { field: 'competencies' });
  return defaults.map((d) => {
    const found = draft.competencies.find((c) => c.key === d.competency);
    if (!found || !isOffered(found)) throw new CatalogueError('link_target', { field: 'competencies' });
    return found.name;
  });
}

/**
 * Throws unless the competency's job types are job types of the draft that are not retired (or ones the edited entry
 * already had: a retired job type stays on it, AIV-P2-047), its core ones are among them, and no job type gets more
 * than `CORE_LIMIT` core competencies in the pack (retired ones not counted).
 */
export function assertCompetencyFits(
  draft: EditorVersion,
  pack: EditorPack,
  input: DraftCompetencyInput,
  // The edited entry's own job types before this save ([] when adding); required so a hint never borrows a competency's.
  kept: readonly string[],
) {
  // shortcut: the form does not list a retired job type, so it can be kept but not unticked; list it when operators ask.
  const offered = new Set([...draft.jobTypes.filter(isOffered).map((t) => t.key), ...kept]);
  if (input.appliesTo.some((t) => !offered.has(t))) throw new CatalogueError('job_type', { field: 'appliesTo' });
  if (input.core.some((t) => !input.appliesTo.includes(t)))
    throw new CatalogueError('core_not_applied', { field: 'core' });
  const others = pack.competencies.filter((c) => isOffered(c) && c.position !== input.position);
  if (input.core.some((t) => others.filter((c) => c.core.includes(t)).length >= CORE_LIMIT))
    throw new CatalogueError('core_limit', { field: 'core' });
}

/*
 * A regional hint is market knowledge shown with evidence, never where someone lives, is from or holds papers for
 * (AIV-P2-046, ADR-013 points 11 and 16). These rules run before the competency rules, on the name and the meaning.
 * Whole words only: "Emirates ID", "Visa card payments" and "data residency rules" stay skills.
 * shortcut: a short list like COUNTRIES; extend it when an operator finds a gap (each addition must keep version 1 passing).
 */
const RESIDENCY: readonly RegExp[] = [
  // "Data residency rules" and "tax residency certificates" are market knowledge; a person's residence is not.
  /\b(?<!(?:data|tax)[ -])residen(?:ce|cy|ts?)\b/i,
  /\b(?:work|employment|entry) (?:visas?|permits?)\b/i,
  /\b(?:visa|iqama|aadhaar|emirates id|national id) (?:holders?|status|sponsorship)\b/i,
  /\b(?:holds?|holding|has|have|having|possess(?:es)?) (?:an? |the |valid )*(?:[\w-]+ )?(?:visa|iqama|aadhaar|emirates id|national id|id card)\b/i,
  /\bvalid (?:[\w-]+ )?(?:id|visa|iqama)\b/i,
  /\b(?:transferable sponsorship|kafala)\b/i,
  /\biqama\b/i,
  /\bpassports?\b/i,
  /\bnationality\b/i,
  /\b(?:lives?|living|located|based|reside[sd]?) in\b/i,
  /\b(?:candidates?|people|someone|engineers?|applicants?) (?:who (?:are|is) )?from\b/i,
];

/** Whether `text` asks for a residency, an origin or papers rather than market knowledge. */
export const residencyRule = (text: string): boolean => RESIDENCY.some((pattern) => pattern.test(text));

/** Throws the refusal the hint form shows: the residency rule first, then every competency rule. */
export function assertFairHint(input: Pick<DraftHintInput, 'name' | 'meaning' | 'evidence'>) {
  for (const field of ['name', 'meaning'] as const)
    if (residencyRule(input[field])) throw new CatalogueError('fairness_residency', { field });
  assertFairCompetency(input);
}

/**
 * A region is market knowledge, never a residency or an origin (ADR-013 points 11 and 16, AIV-P2-059): its label, and
 * its key read as words, go through the hint's residency rule and every competency rule.
 */
const unfairRegion = (text: string) => residencyRule(text) || fairnessRule(text) !== null;
export function assertFairRegion(input: Pick<DraftRegionInput, 'key' | 'label'>) {
  if (unfairRegion(input.label)) throw new CatalogueError('fairness_region', { field: 'label' });
  if (unfairRegion(input.key.replaceAll('_', ' '))) throw new CatalogueError('fairness_region', { field: 'key' });
}

/**
 * A skill is a skill, never an employer or an origin (ADR-013 point 11, AIV-P1-558): its name and description go through
 * the competency rules, and its aliases through the name rules.
 */
export function assertFairSkill({
  name,
  description,
  aliases,
}: Pick<DraftSkillInput, 'name' | 'description'> & { aliases: readonly { alias: string }[] }) {
  const texts: [string, 'name' | 'description' | 'aliases'][] = [
    [name, 'name'],
    [description, 'description'],
    ...aliases.map((a): [string, 'aliases'] => [a.alias, 'aliases']),
  ];
  for (const [text, field] of texts) {
    const rule = fairnessRule(text);
    if (rule) throw new CatalogueError(rule === 'employer' ? 'fairness_employer' : 'fairness_origin', { field });
  }
}

/**
 * The checks a skill save makes against the draft: the aliases are not repeated, their contexts are offered families,
 * no competency is linked twice, and every link names a competency of the draft that is not archived: a pack
 * competency, or with no pack a platform competency or a job type's starter (AIV-P1-683). A link the skill already
 * had (`kept`) stays valid even if its competency was archived since, so the skill can still be edited.
 */
export function assertSkillFits(
  draft: EditorVersion,
  input: Pick<DraftSkillInput, 'name' | 'aliases' | 'links'>,
  kept: readonly { packKey: string | null; competency: string }[] = [],
) {
  if (repeatedAlias(input.name, input.aliases)) throw new CatalogueError('alias_taken', { field: 'aliases' });
  const families = new Set(draft.families.filter(isOffered).map((f) => f.key));
  if (input.aliases.some((a) => a.context !== null && !families.has(a.context)))
    throw new CatalogueError('family', { field: 'aliases' });
  if (repeatedLink(input.links)) throw new CatalogueError('link_twice', { field: 'links' });
  const unpacked = new Set([
    ...draft.jobTypes.filter((t) => !isArchived(t)).flatMap((t) => t.starterCompetencies.map(nameKey)),
    ...draft.competencies.filter((c) => !isArchived(c)).map((c) => nameKey(c.name)),
  ]);
  const inPack = (packKey: string, name: string) =>
    draft.packs.some(
      (p) =>
        p.key === packKey &&
        !isArchived(p) &&
        p.competencies.some((c) => !isArchived(c) && nameKey(c.name) === nameKey(name)),
    );
  const wasKept = (l: { packKey: string | null; competency: string }) =>
    kept.some((k) => k.packKey === l.packKey && nameKey(k.competency) === nameKey(l.competency));
  if (
    input.links.some(
      (l) =>
        !wasKept(l) && (l.packKey === null ? !unpacked.has(nameKey(l.competency)) : !inPack(l.packKey, l.competency)),
    )
  )
    throw new CatalogueError('link_target', { field: 'links' });
}
