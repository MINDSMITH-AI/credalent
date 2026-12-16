// The catalogue editor at /ops/master-data (AIV-P2-045, ADR-013): what the page shows of the draft, the form values and
// what a save answers. Pure (ADR-003). The input schemas and rules are the jobs module's; the server checks them again.
import {
  catalogueDiff,
  dependents,
  NO_USE,
  ENTRY_STATES,
  ENTRY_TRANSITIONS,
  entryStateSchema,
  competencyStatus,
  draftCompetencySchema,
  draftJobTypeSchema,
  draftPackSchema,
  isNewInDraft,
  isOffered,
  jobTypeStatus,
  packStatus,
  retireEntrySchema,
  type CatalogueChange,
  type CatalogueEditorView,
  type CatalogueErrorCode,
  type CatalogueField,
  type DraftCompetencyInput,
  type EditorCompetency,
  type CatalogueUse,
  type Use,
  type EntryState,
  type EntryStateInput,
  type EntryStatus,
} from '@credalent/jobs';
import type { ZodError } from 'zod';

export { draftCompetencySchema, draftJobTypeSchema, draftPackSchema, entryStateSchema, retireEntrySchema };
export type { EntryStatus } from '@credalent/jobs';

export type CompetencyRow = Pick<
  EditorCompetency,
  'position' | 'name' | 'meaning' | 'evidence' | 'levels' | 'appliesTo' | 'core' | 'levelNeeded'
> & { status: EntryStatus; removable: boolean };
export type PackRow = {
  key: string;
  label: string;
  status: EntryStatus;
  removable: boolean;
  /** Competencies and regional hints resting on this kit. */
  dependents: number;
  competencies: CompetencyRow[];
};
/** A job type in the draft, retired ones too (they stay listed, never deleted). */
export type JobTypeRow = {
  key: string;
  label: string;
  evidence: string;
  starters: string[];
  status: EntryStatus;
  /** Competencies and regional hints that apply to this job type. */
  dependents: number;
};

/** The draft's version and revision name it in every save, so a save on another draft or an older copy is stale. */
export type DraftModel = {
  version: number;
  revision: number;
  /** The job types a competency may apply to: the draft's, not retired. */
  jobTypes: { key: string; label: string }[];
  /** Every job type of the draft in Add a job order, for the job type list (AIV-P2-047). */
  jobTypeEntries: JobTypeRow[];
  packs: PackRow[];
  /** What the draft changes against the published version: the publish preview's diff (AIV-P2-049). */
  changes: CatalogueChange[];
  /** Where each definition is used, counted over every workspace (AIV-P1-555); empty before the read arrives. */
  usage: CatalogueUse | null;
};

/**
 * The draft as the editor lists it: every pack with its status word, each competency with its own, and whether it is
 * new in the draft (so it is removed, not retired, and a new pack's key may still change). Null when no draft is open.
 * shortcut: English labels only; pick the viewer's locale when the console ships in Arabic (AIV-P5-009).
 */
export function draftModel(
  { published, draft }: CatalogueEditorView,
  usage: CatalogueUse | null = null,
): DraftModel | null {
  if (!draft) return null;
  return {
    version: draft.version,
    revision: draft.revision,
    jobTypes: draft.jobTypes.filter(isOffered).map((t) => ({ key: t.key, label: t.label.en })),
    jobTypeEntries: draft.jobTypes.map((t) => ({
      key: t.key,
      label: t.label.en,
      evidence: t.evidence.en,
      starters: [...t.starterCompetencies],
      status: jobTypeStatus(published, t),
      dependents: dependents(draft, { kind: 'jobType', key: t.key }),
    })),
    packs: draft.packs.map((pack) => ({
      key: pack.key,
      label: pack.label.en,
      status: packStatus(published, pack),
      removable: isNewInDraft(published, pack.key),
      dependents: dependents(draft, { kind: 'pack', key: pack.key }),
      competencies: pack.competencies.map((c) => ({
        position: c.position,
        name: c.name,
        meaning: c.meaning,
        evidence: c.evidence,
        levels: c.levels,
        appliesTo: c.appliesTo,
        core: c.core,
        levelNeeded: c.levelNeeded,
        status: competencyStatus(published, pack.key, c),
        removable: isNewInDraft(published, pack.key, c.position),
      })),
    })),
    changes: catalogueDiff(published, draft),
    usage,
  };
}

/** The pack form. `previousKey` null adds one. */
export type PackForm = {
  previousKey: string | null;
  key: string;
  label: string;
  keyEditable: boolean;
  /** Why to go on although the name looks like another entry; empty until the operator is warned. */
  duplicateReason?: string;
};
export const newPackForm = (): PackForm => ({ previousKey: null, key: '', label: '', keyEditable: true });
export const packFormFor = (row: PackRow): PackForm => ({
  previousKey: row.key,
  key: row.key,
  label: row.label,
  keyEditable: row.removable,
});

/**
 * The job type form: `adding` adds one; its key is fixed once saved. `position` counts from 1 in the Add a job list,
 * which leaves out retired job types; the save sends it from 0.
 */
export type JobTypeForm = {
  adding: boolean;
  key: string;
  label: string;
  evidence: string;
  starters: string[];
  position: number;
  duplicateReason?: string;
};
export const newJobTypeForm = (draft: DraftModel): JobTypeForm => ({
  adding: true,
  key: '',
  label: '',
  evidence: '',
  starters: ['', '', '', ''],
  position: draft.jobTypes.length + 1,
});
export const jobTypeFormFor = (draft: DraftModel, row: JobTypeRow): JobTypeForm => ({
  adding: false,
  key: row.key,
  label: row.label,
  evidence: row.evidence,
  starters: [...row.starters],
  position: draft.jobTypes.findIndex((t) => t.key === row.key) + 1,
});
/** The job type form as the save action takes it; empty starters are sent, so the schema names the starters field. */
export const jobTypeInput = ({ version, revision }: DraftModel, form: JobTypeForm) => ({
  version,
  revision,
  ...form,
  key: form.key.trim(),
  position: form.position - 1,
  duplicateReason: reasonOrUndefined(form.duplicateReason),
});

/** A reason as the schemas take it: absent when empty, so an empty box is never an invalid reason. */
export const reasonOrUndefined = (reason: string | undefined) => reason?.trim() || undefined;

/**
 * The competency form: `position` null adds one to `packKey`. Type is always Desirable, so it is not a field.
 */
export type CompetencyForm = Omit<DraftCompetencyInput, 'version' | 'revision' | 'levelNeeded'> & {
  levelNeeded: 2 | 3;
};
export const newCompetencyForm = (packKey: string): CompetencyForm => ({
  packKey,
  position: null,
  name: '',
  meaning: '',
  evidence: '',
  levels: { 1: '', 3: '', 5: '' },
  appliesTo: [],
  core: [],
  levelNeeded: 3,
});
export const competencyFormFor = (packKey: string, row: CompetencyRow): CompetencyForm => ({
  packKey,
  position: row.position,
  name: row.name,
  meaning: row.meaning,
  evidence: row.evidence,
  levels: { ...row.levels },
  appliesTo: [...row.appliesTo],
  core: [...row.core],
  levelNeeded: row.levelNeeded === 2 ? 2 : 3,
});

/** Ticks or unticks a job type; unticking applies-to also drops it from core, so core stays within applies-to. */
export function toggleJobType(form: CompetencyForm, list: 'appliesTo' | 'core', key: string): CompetencyForm {
  const on = !form[list].includes(key);
  const next = on ? [...form[list], key] : form[list].filter((k) => k !== key);
  if (list === 'core')
    return {
      ...form,
      core: next,
      appliesTo: on && !form.appliesTo.includes(key) ? [...form.appliesTo, key] : form.appliesTo,
    };
  return { ...form, appliesTo: next, core: on ? form.core : form.core.filter((k) => k !== key) };
}

/** A form field the error goes under: the refused rule's field, or the first field the schema refused. */
export type EditorField = CatalogueField | 'label' | 'levels' | 'position' | 'reason' | 'to';

/** What a save answers. `invalid` names the field the schema refused; `stale` names who saved last (null: unknown). */
export type CatalogueSaveResult =
  | { ok: true }
  | {
      ok: false;
      error: CatalogueErrorCode | 'invalid' | 'failed';
      field?: EditorField;
      by?: string | null;
      /** For `duplicate`: the name of the entry it looks like. */
      duplicateOf?: string;
      /** For a competency: the kit that holds the match. */
      duplicateIn?: string;
    };

/** The entry a state change names, with the name it is shown by. */
type WithoutSave<U> = U extends unknown ? Omit<U, 'version' | 'revision' | 'to' | 'reason'> : never;
export type StateTarget = WithoutSave<EntryStateInput>;

/** The state change form: where the entry is, where to, and why. `to` is empty until one is chosen. */
export type StateForm = { target: StateTarget; name: string; from: EntryState; to: EntryState | ''; reason: string };

/** The state an entry is in, from the status word it is listed with (live and changed are published). */
export const stateOfStatus = (status: EntryStatus): EntryState =>
  status === 'draft' || status === 'deprecated' || status === 'archived' ? status : 'published';

/** Where an entry may move from `from`, in lifecycle order. */
export const stateTargets = (from: EntryState): EntryState[] =>
  ENTRY_STATES.filter((s) => ENTRY_TRANSITIONS[from].includes(s));

const FIELDS: readonly string[] = [
  'key',
  'label',
  'name',
  'meaning',
  'evidence',
  'levels',
  'appliesTo',
  'core',
  'starters',
  'position',
  'reason',
  'to',
];

/** The schema's refusal as a save result, naming the first field it refused. */
export function invalidResult(error: ZodError): CatalogueSaveResult {
  const path = error.issues.map((issue) => String(issue.path[0])).find((p) => FIELDS.includes(p));
  return path ? { ok: false, error: 'invalid', field: path as EditorField } : { ok: false, error: 'failed' };
}

export type Refusal = Extract<CatalogueSaveResult, { ok: false }>;

/** The editor's view model: the draft, the open form (one at a time) and the last refusal. */
export type EditorViewModel = {
  draft: DraftModel;
  packForm: PackForm | null;
  competencyForm: CompetencyForm | null;
  jobTypeForm: JobTypeForm | null;
  /** The open "Change state" form (AIV-P1-555), or null. */
  stateForm: StateForm | null;
  /** The open form's refusal, or a retire's when no form is open. */
  error: Refusal | null;
  pending: boolean;
  onAddPack: () => void;
  onEditPack: (pack: PackRow) => void;
  onPackChange: (patch: Partial<Pick<PackForm, 'key' | 'label' | 'duplicateReason'>>) => void;
  onAddCompetency: (packKey: string) => void;
  onEditCompetency: (packKey: string, row: CompetencyRow) => void;
  onCompetencyChange: (patch: Partial<CompetencyForm>) => void;
  onToggleJobType: (list: 'appliesTo' | 'core', key: string) => void;
  onAddJobType: () => void;
  onEditJobType: (row: JobTypeRow) => void;
  onJobTypeChange: (patch: Partial<Omit<JobTypeForm, 'adding'>>) => void;
  onRetireJobType: (key: string) => Promise<void>;
  onChangeState: (target: StateTarget, name: string, status: EntryStatus) => void;
  onStateChange: (patch: Partial<Pick<StateForm, 'to' | 'reason'>>) => void;
  onSave: () => Promise<void>;
  onClose: () => void;
  /** After a stale save: closes the form and loads the latest draft. */
  onReload: () => void;
  onRetire: (packKey: string, position?: number) => Promise<void>;
  /** Copies an entry's internal key; `copiedKey` is the key just copied, for the button's "Copied" (AIV-P1-390). */
  copiedKey: string | null;
  onCopyKey: (key: string) => void;
};

/** What a definition's use reads as: null when the usage read failed ("not yet available", never a made-up zero). */
export const usageOf = (draft: DraftModel, list: keyof CatalogueUse, key: string): Use | null =>
  draft.usage === null ? null : (draft.usage[list][key] ?? NO_USE);
