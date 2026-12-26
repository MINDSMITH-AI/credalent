// The master-data record forms (AIV-P1-568, DESIGN.md Forms): what each page form holds, how it is checked before it is
// sent and what each footer button sends. Pure (ADR-003); the jobs module's schemas are the rules, the server checks again.
import {
  MAX_DEFAULTS,
  PROFICIENCY_LEVELS,
  type DraftCompetencyInput,
  type EntryState,
  type JobTypeDefault,
} from '@credalent/jobs';
import type { ZodError } from 'zod';
import {
  draftCompetencySchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftPlatformCompetencySchema,
  FIELDS,
  type CompetencyRow,
  type DraftModel,
  type EditorViewModel,
  type Refusal,
  type JobTypeRow,
  type PackRow,
  type PlatformCompetencyRow,
} from './catalogueEditor.ts';

/** "Save draft" keeps the entry a draft; "Publish version" makes it live and needs a reason. */
export type SaveMode = 'draft' | 'publish';

/** The competency levels the form asks for: a fixed grid, so another level is one more number here (and in the schema). */
export const LEVELS = PROFICIENCY_LEVELS;

/** The fields with an error: a field's id, or `levels.<n>`, `competencies.<n>` … for one row of a list. */
export type Problems = Partial<Record<string, true>>;

const ROWS = ['levels', 'indicators', 'negativeIndicators', 'aliases', 'competencies', 'skills'];

/** Each issue of a failed parse, by the field it names (and the level row). */
export function problemsOf(error: ZodError | undefined): Problems {
  const found: Problems = {};
  for (const { path } of error?.issues ?? []) {
    const [field, row] = path;
    if (typeof field === 'string' && FIELDS.includes(field))
      found[ROWS.includes(field) && row !== undefined ? `${field}.${String(row)}` : field] = true;
  }
  return found;
}

/** Publishing needs the reason; saving a draft takes one if given. */
const withReason = (problems: Problems, reason: string, mode: SaveMode): Problems =>
  mode === 'publish' && !reason.trim() ? { ...problems, reason: true } : problems;

/** A reason as the schemas take it: absent when empty, so an empty box is never an invalid reason. */
export const reasonOrUndefined = (reason: string | undefined) => reason?.trim() || undefined;

/**
 * What the `draft` flag sends: Save draft on a new entry stores a draft; saving a draft entry keeps it, and publishing it moves it to
 * published in the same save. Anything else sends nothing.
 */
const draftFlag = (adding: boolean, entry: EntryState | null, mode: SaveMode) =>
  adding ? (mode === 'draft' ? { draft: true } : {}) : entry === 'draft' ? { draft: mode === 'draft' } : {};

const extras = (
  v: { duplicateReason: string; reason: string },
  adding: boolean,
  entry: EntryState | null,
  mode: SaveMode,
) => ({
  ...draftFlag(adding, entry, mode),
  ...(reasonOrUndefined(v.duplicateReason) && { duplicateReason: reasonOrUndefined(v.duplicateReason) }),
  ...(reasonOrUndefined(v.reason) && { reason: reasonOrUndefined(v.reason) }),
});

/** A key the form suggests for a new entry from its name: the catalogue's key rule, fixed once saved. */
export const keyFromName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 's_$1')
    .slice(0, 48);

/** Whether the form differs from the record it was opened on. */
export const isDirty = (initial: unknown, values: unknown) => JSON.stringify(initial) !== JSON.stringify(values);

// --- Industry pack ---------------------------------------------------------------------------------------------------

export type PackValues = { key: string; label: string; duplicateReason: string; reason: string };
export const newPackValues = (): PackValues => ({ key: '', label: '', duplicateReason: '', reason: '' });
export const packValuesFor = (row: PackRow): PackValues => ({ ...newPackValues(), key: row.key, label: row.label });

export const packSave = (
  { version, revision }: DraftModel,
  previousKey: string | null,
  entry: EntryState | null,
  v: PackValues,
  mode: SaveMode,
) => ({
  version,
  revision,
  previousKey,
  key: v.key.trim(),
  label: v.label,
  ...extras(v, previousKey === null, entry, mode),
});

export const checkPack = (
  draft: DraftModel,
  previousKey: string | null,
  entry: EntryState | null,
  v: PackValues,
  mode: SaveMode,
) =>
  withReason(problemsOf(draftPackSchema.safeParse(packSave(draft, previousKey, entry, v, mode)).error), v.reason, mode);

// --- Job type ----------------------------------------------------------------------------------------------------------

/** A default competency row as the table holds it: the catalogue competency's key, weight, level and requirement. */
export type DefaultValue = { -readonly [K in keyof JobTypeDefault]: JobTypeDefault[K] };

export type JobTypeValues = {
  key: string;
  label: string;
  evidence: string;
  /** Its family's key, '' for none. */
  family: string;
  competencies: DefaultValue[];
  /** Counts from 1 in the Add a job list, which leaves out archived job types; the save sends it from 0. */
  position: number;
  duplicateReason: string;
  reason: string;
};
export { MAX_DEFAULTS };

export const newJobTypeValues = (draft: DraftModel): JobTypeValues => ({
  key: '',
  label: '',
  evidence: '',
  family: '',
  competencies: [],
  position: draft.jobTypes.length + 1,
  duplicateReason: '',
  reason: '',
});
export const jobTypeValuesFor = (draft: DraftModel, row: JobTypeRow): JobTypeValues => ({
  key: row.key,
  label: row.label,
  evidence: row.evidence,
  family: row.family ?? '',
  competencies: row.defaults.map((d) => ({ ...d })),
  position: draft.jobTypes.findIndex((t) => t.key === row.key) + 1,
  duplicateReason: '',
  reason: '',
});

/** The weights' sum, shown in the table's Total row; a save needs exactly 100. */
export const weightTotal = (rows: readonly { weightPercent: number }[]) =>
  rows.reduce((sum, r) => sum + (Number.isFinite(r.weightPercent) ? r.weightPercent : 0), 0);

/**
 * The competencies the picker offers: published or deprecated ones not in the table yet (a draft or archived one is
 * never a default), by name.
 */
export const offeredDefaults = (draft: DraftModel, rows: readonly { competency: string }[]) =>
  draft.competencyEntries
    .filter((c) => c.status !== 'draft' && c.status !== 'archived' && !rows.some((r) => r.competency === c.key))
    .toSorted((a, b) => a.name.localeCompare(b.name));

/** A picked competency's row: Required at level 3, weighted with what is left of 100 (at least 1). */
export const newDefault = (competency: string, rows: readonly { weightPercent: number }[]): DefaultValue => ({
  competency,
  weightPercent: Math.min(100, Math.max(1, 100 - weightTotal(rows))),
  levelNeeded: 3,
  type: 'mandatory',
});

export const jobTypeSave = (
  { version, revision, familyOptions }: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  { key, label, evidence, family, competencies, position, ...rest }: JobTypeValues,
  mode: SaveMode,
) => ({
  version,
  revision,
  adding,
  key: key.trim(),
  label,
  evidence,
  competencies,
  position: position - 1,
  // Left out keeps the family it has: an unchanged family that is no longer offered is not sent back to be refused.
  ...(familyOptions.some((f) => f.key === family) && { family }),
  ...extras(rest, adding, entry, mode),
});

export const checkJobType = (
  draft: DraftModel,
  adding: boolean,
  entry: EntryState | null,
  v: JobTypeValues,
  mode: SaveMode,
): Problems => {
  const problems = withReason(
    problemsOf(draftJobTypeSchema.safeParse(jobTypeSave(draft, adding, entry, v, mode)).error),
    v.reason,
    mode,
  );
  // The server refuses a total other than 100 too (`weights_total`); the form says so before sending.
  return v.competencies.length > 0 && weightTotal(v.competencies) !== 100 ? { ...problems, weights: true } : problems;
};

// --- Platform competency (AIV-P1-683) ---------------------------------------------------------------------------------

export type LinkedSkillValue = { skill: string; importance: number; role: 'fundamental' | 'supporting' };

export type PlatformCompetencyValues = {
  key: string;
  name: string;
  meaning: string;
  evidence: string;
  levels: { 1: string; 2: string; 3: string; 4: string; 5: string };
  skills: LinkedSkillValue[];
  duplicateReason: string;
  reason: string;
};

export const newPlatformCompetencyValues = (): PlatformCompetencyValues => ({
  key: '',
  name: '',
  meaning: '',
  evidence: '',
  levels: { 1: '', 2: '', 3: '', 4: '', 5: '' },
  skills: [],
  duplicateReason: '',
  reason: '',
});
export const platformCompetencyValuesFor = (row: PlatformCompetencyRow): PlatformCompetencyValues => ({
  key: row.key,
  name: row.name,
  meaning: row.meaning,
  evidence: row.evidence,
  levels: { ...row.levels },
  skills: row.skills.map(({ skill, importance, role }) => ({ skill, importance, role })),
  duplicateReason: '',
  reason: '',
});

/** The skills the search may link: not archived and not linked yet, by name. */
export const linkableSkills = (draft: DraftModel, linked: readonly { skill: string }[], query: string) => {
  const q = query.trim().toLowerCase();
  return draft.skillEntries
    .filter((k) => k.status !== 'archived' && !linked.some((l) => l.skill === k.key))
    .filter((k) => !q || k.name.toLowerCase().includes(q) || k.aliases.some((a) => a.alias.toLowerCase().includes(q)))
    .toSorted((a, b) => a.name.localeCompare(b.name));
};

/**
 * What a footer button sends. Indicators are not on the form (the mockup has none): an edit sends the ones it has back
 * unchanged, a new competency starts with none.
 */
export const platformCompetencySave = (
  { version, revision }: DraftModel,
  row: PlatformCompetencyRow | undefined,
  entry: EntryState | null,
  { duplicateReason, reason, key, ...fields }: PlatformCompetencyValues,
  mode: SaveMode,
) => ({
  version,
  revision,
  adding: row === undefined,
  key: key.trim(),
  ...fields,
  indicators: [...(row?.indicators ?? [])],
  negativeIndicators: [...(row?.negativeIndicators ?? [])],
  ...extras({ duplicateReason, reason }, row === undefined, entry, mode),
});

export const checkPlatformCompetency = (
  draft: DraftModel,
  row: PlatformCompetencyRow | undefined,
  entry: EntryState | null,
  v: PlatformCompetencyValues,
  mode: SaveMode,
) =>
  withReason(
    problemsOf(draftPlatformCompetencySchema.safeParse(platformCompetencySave(draft, row, entry, v, mode)).error),
    v.reason,
    mode,
  );

// --- Competency --------------------------------------------------------------------------------------------------------

export type CompetencyValues = Pick<
  DraftCompetencyInput,
  'name' | 'meaning' | 'evidence' | 'appliesTo' | 'core' | 'levels' | 'indicators' | 'negativeIndicators'
> & { levelNeeded: 2 | 3; skills: LinkedSkillValue[]; duplicateReason: string; reason: string };

export const newCompetencyValues = (): CompetencyValues => ({
  name: '',
  meaning: '',
  evidence: '',
  levels: { 1: '', 2: '', 3: '', 4: '', 5: '' },
  indicators: [],
  negativeIndicators: [],
  appliesTo: [],
  core: [],
  levelNeeded: 3,
  skills: [],
  duplicateReason: '',
  reason: '',
});
export const competencyValuesFor = (row: CompetencyRow): CompetencyValues => ({
  name: row.name,
  meaning: row.meaning,
  evidence: row.evidence,
  // A version published before the five levels has no 2 or 4: the form asks for them, so they start empty.
  levels: { 1: row.levels[1], 2: row.levels[2] ?? '', 3: row.levels[3], 4: row.levels[4] ?? '', 5: row.levels[5] },
  indicators: [...row.indicators],
  negativeIndicators: [...row.negativeIndicators],
  appliesTo: [...row.appliesTo],
  core: [...row.core],
  levelNeeded: row.levelNeeded === 2 ? 2 : 3,
  skills: row.skills.map(({ skill, importance, role }) => ({ skill, importance, role })),
  duplicateReason: '',
  reason: '',
});

/** Ticks or unticks a job type; unticking applies-to also drops it from core, so core stays within applies-to. */
export function toggleJobType(
  v: Pick<CompetencyValues, 'appliesTo' | 'core'>,
  list: 'appliesTo' | 'core',
  key: string,
): Pick<CompetencyValues, 'appliesTo' | 'core'> {
  const on = !v[list].includes(key);
  const next = on ? [...v[list], key] : v[list].filter((k) => k !== key);
  if (list === 'core')
    return { core: next, appliesTo: on && !v.appliesTo.includes(key) ? [...v.appliesTo, key] : v.appliesTo };
  return { appliesTo: next, core: on ? v.core : v.core.filter((k) => k !== key) };
}

export const competencySave = (
  { version, revision }: DraftModel,
  at: { packKey: string; position: number | null },
  entry: EntryState | null,
  { duplicateReason, reason, ...fields }: CompetencyValues,
  mode: SaveMode,
) => ({
  version,
  revision,
  ...at,
  ...fields,
  ...extras({ duplicateReason, reason }, at.position === null, entry, mode),
});

export const checkCompetency = (
  draft: DraftModel,
  at: { packKey: string; position: number | null },
  entry: EntryState | null,
  v: CompetencyValues,
  mode: SaveMode,
) => ({
  ...withReason(
    problemsOf(draftCompetencySchema.safeParse(competencySave(draft, at, entry, v, mode)).error),
    v.reason,
    mode,
  ),
  // Evidence may reach the schema empty so the server can name it; the form asks for it up front.
  ...(v.evidence.trim() ? {} : { evidence: true as const }),
});

/** What a record form shows and does: the controller's view model (hooks/useCatalogueFormController.ts). */
export type RecordFormView<V extends object> = {
  /** The save only asks a second person (the operator's role may not publish alone): the buttons say so. */
  asks?: boolean;
  formRef: { current: HTMLFormElement | null };
  values: V;
  /** The fields with an error to show: found on blur or on submit, cleared when the field is edited. */
  shown: Problems;
  /** The server's refusal of the last save, or null. */
  refusal: Refusal | null;
  /** The button that is saving, or null. */
  pending: SaveMode | null;
  /** The form differs from the record it was opened on: "Unsaved changes". */
  dirty: boolean;
  guard: { asking: boolean; leaveTo: (to: string) => void; onKeepEditing: () => void; onDiscard: () => void };
  onChange: (patch: Partial<V>) => void;
  onBlur: (field: string) => void;
  onCancel: () => void;
  onSubmit: (mode: SaveMode) => Promise<void>;
};

/** What a record form component takes: its controller, the Archive dialog's, the entry's state (null while adding). */
export type RecordFormProps<V extends object> = {
  draft: DraftModel;
  form: RecordFormView<V>;
  archive: EditorViewModel;
  entry: EntryState | null;
};
