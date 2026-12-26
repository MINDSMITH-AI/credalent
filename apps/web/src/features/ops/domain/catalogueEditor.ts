// The catalogue editor at /ops/master-data (AIV-P2-045, ADR-013): what the page shows of the draft, the form values and
// what a save answers. Pure (ADR-003). The input schemas and rules are the jobs module's; the server checks them again.
import {
  catalogueDiff,
  competencyUseKey,
  dependents,
  NO_USE,
  ENTRY_STATES,
  ENTRY_TRANSITIONS,
  entryStateSchema,
  competencyStatus,
  draftCompetencySchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftSkillSchema,
  draftPlatformCompetencySchema,
  isArchived,
  isNewInDraft,
  isOffered,
  nameKey,
  platformCompetencyStatus,
  jobTypeStatus,
  packStatus,
  hintStatus,
  regionStatus,
  skillStatus,
  type CatalogueChange,
  type CatalogueEditorView,
  type CatalogueErrorCode,
  type CatalogueField,
  type CatalogueSkill,
  type EditorCompetency,
  type CatalogueUse,
  type Use,
  type EntryState,
  type EntryStateInput,
  type EntryStatus,
  type JobTypeDefault,
  type PlatformCompetency,
} from '@credalent/jobs';
import type { ZodError } from 'zod';

export {
  draftCompetencySchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftPlatformCompetencySchema,
  draftSkillSchema,
  entryStateSchema,
};
export type { EntryStatus } from '@credalent/jobs';

/** A skill linked to a competency, as its editor's "Linked skills" card lists it. */
export type LinkedSkillRow = { skill: string; name: string; importance: number; role: 'fundamental' | 'supporting' };

export type CompetencyRow = Pick<
  EditorCompetency,
  | 'position'
  | 'name'
  | 'meaning'
  | 'evidence'
  | 'levels'
  | 'indicators'
  | 'negativeIndicators'
  | 'appliesTo'
  | 'core'
  | 'levelNeeded'
> & {
  status: EntryStatus;
  removable: boolean;
  /** The skills linked to it, by its kit and name (AIV-P1-686). */
  skills: LinkedSkillRow[];
};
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
  /** Its default competencies with weight, level and type (AIV-P1-683). */
  defaults: JobTypeDefault[];
  /** Its family's key, or null when it has none yet. */
  family: string | null;
  status: EntryStatus;
  /** Competencies and regional hints that apply to this job type. */
  dependents: number;
};

/**
 * A platform competency as the Competencies list and its form show it (AIV-P1-683): the job types that take it as a
 * default and the skills linked to it (by its name, with no pack).
 */
export type PlatformCompetencyRow = Omit<PlatformCompetency, 'state'> & {
  status: EntryStatus;
  jobTypes: { key: string; label: string }[];
  skills: LinkedSkillRow[];
};

/** A skill as the Skills list and its form show it (AIV-P1-558), with its aliases and its links to competencies. */
export type SkillRow = Omit<CatalogueSkill, 'state'> & { status: EntryStatus };

/** A region as the Regions list shows it, with how many regional hints rest on it. */
export type RegionRow = { key: string; label: string; status: EntryStatus; hints: number };
/** A regional hint as the Regions list shows it: its kit, its region and its place among them. */
export type HintRow = {
  packKey: string;
  packLabel: string;
  region: string;
  regionLabel: string;
  position: number;
  name: string;
  status: EntryStatus;
};

/** The draft's version and revision name it in every save, so a save on another draft or an older copy is stale. */
export type DraftModel = {
  /**
   * The operator's role needs a second person to publish master data (ADR-029 point 6), set by the server page: each
   * save's button then says it asks. The server decides whatever the page shows.
   */
  asks?: boolean;
  version: number;
  revision: number;
  /** The job types a competency may apply to: the draft's, not retired. */
  jobTypes: { key: string; label: string }[];
  /** Every job type of the draft in Add a job order, for the job type list (AIV-P2-047). */
  jobTypeEntries: JobTypeRow[];
  packs: PackRow[];
  /** Every region of the draft, archived ones too (AIV-P1-568: the Regions list changes their state). */
  regionEntries: RegionRow[];
  hintEntries: HintRow[];
  /** Every skill of the draft, archived ones too (AIV-P1-558). */
  skillEntries: SkillRow[];
  /** Every platform competency of the draft, archived ones too (AIV-P1-683). */
  competencyEntries: PlatformCompetencyRow[];
  /** The families that are offered (published or deprecated): a job type's family, an alias's context (AIV-P1-556). */
  familyOptions: { key: string; label: string }[];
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
  /** The skills linked to a competency: a platform one has no pack, a kit one is named within its pack. */
  const linkedSkills = (packKey: string | null, name: string): LinkedSkillRow[] =>
    draft.skills.flatMap((k) =>
      k.links
        .filter((l) => l.packKey === packKey && nameKey(l.competency) === nameKey(name))
        .map((l) => ({ skill: k.key, name: k.name, importance: l.importance, role: l.role })),
    );
  return {
    version: draft.version,
    revision: draft.revision,
    jobTypes: draft.jobTypes.filter(isOffered).map((t) => ({ key: t.key, label: t.label.en })),
    jobTypeEntries: draft.jobTypes.map((t) => ({
      key: t.key,
      label: t.label.en,
      evidence: t.evidence.en,
      starters: [...t.starterCompetencies],
      defaults: [...t.defaults],
      family: t.family,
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
        indicators: c.indicators,
        negativeIndicators: c.negativeIndicators,
        appliesTo: c.appliesTo,
        core: c.core,
        levelNeeded: c.levelNeeded,
        status: competencyStatus(published, pack.key, c),
        removable: isNewInDraft(published, pack.key, c.position),
        skills: linkedSkills(pack.key, c.name),
      })),
    })),
    regionEntries: draft.regions.map((r) => ({
      key: r.key,
      label: r.label.en,
      status: regionStatus(published, r),
      hints: draft.packs.reduce((n, p) => n + p.hints.filter((h) => h.region === r.key).length, 0),
    })),
    hintEntries: draft.packs.flatMap((p) =>
      p.hints.map((h) => ({
        packKey: p.key,
        packLabel: p.label.en,
        region: h.region,
        regionLabel: draft.regions.find((r) => r.key === h.region)?.label.en ?? h.region,
        position: h.position,
        name: h.name,
        status: hintStatus(published, p.key, h),
      })),
    ),
    skillEntries: draft.skills.map((k) => {
      const { state: _state, ...rest } = k;
      return { ...rest, status: skillStatus(published, k) };
    }),
    competencyEntries: draft.competencies.map((full) => {
      const { state: _state, ...c } = full;
      return {
        ...c,
        status: platformCompetencyStatus(published, full),
        jobTypes: draft.jobTypes
          .filter((t) => !isArchived(t) && t.defaults.some((d) => d.competency === c.key))
          .map((t) => ({ key: t.key, label: t.label.en })),
        skills: linkedSkills(null, c.name),
      };
    }),
    familyOptions: draft.families.filter(isOffered).map((f) => ({ key: f.key, label: f.label.en })),
    changes: catalogueDiff(published, draft),
    usage,
  };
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
export type StateForm = {
  target: StateTarget;
  name: string;
  from: EntryState;
  to: EntryState | '';
  reason: string;
  /** What uses the entry, for "Used by N jobs"; null when the usage read failed or the entry has none counted. */
  use: Use | null;
};

/** The state an entry is in, from the status word it is listed with (live and changed are published). */
export const stateOfStatus = (status: EntryStatus): EntryState =>
  status === 'draft' || status === 'deprecated' || status === 'archived' ? status : 'published';

/** Where an entry may move from `from`, in lifecycle order. */
export const stateTargets = (from: EntryState): EntryState[] =>
  ENTRY_STATES.filter((s) => ENTRY_TRANSITIONS[from].includes(s));

export const FIELDS: readonly string[] = [
  'key',
  'label',
  'name',
  'category',
  'description',
  'aliases',
  'links',
  'meaning',
  'evidence',
  'levels',
  'indicators',
  'negativeIndicators',
  'appliesTo',
  'core',
  'starters',
  'competencies',
  'skills',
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

/** The editor's view model: the draft, the open "Change state" form and the last refusal. */
export type EditorViewModel = {
  draft: DraftModel;
  /** The open "Change state" form (AIV-P1-555), or null. */
  stateForm: StateForm | null;
  error: Refusal | null;
  pending: boolean;
  /** Opens the state dialog for an entry; `to` presets the new state (Archive on a form). */
  onChangeState: (target: StateTarget, name: string, status: EntryStatus, to?: EntryState) => void;
  onStateChange: (patch: Partial<Pick<StateForm, 'to' | 'reason'>>) => void;
  onSave: () => Promise<void>;
  onClose: () => void;
  /** After a stale save: closes the form and loads the latest draft. */
  onReload: () => void;
  /** Copies an entry's internal key; `copiedKey` is the key just copied, for the button's "Copied" (AIV-P1-390). */
  copiedKey: string | null;
  /** The operator's role may only read master data (ADR-029 point 6): no Edit and no Change state is offered. */
  readOnly?: boolean;
  onCopyKey: (key: string) => void;
};

/** What a definition's use reads as: null when the usage read failed ("not yet available", never a made-up zero). */
export const usageOf = (draft: DraftModel, list: keyof CatalogueUse, key: string): Use | null =>
  draft.usage === null ? null : (draft.usage[list][key] ?? NO_USE);

/** Where the entry a state change names is used: its jobs, counted over every workspace; null when not known. */
export function usedBy(draft: DraftModel, target: StateTarget, name: string): Use | null {
  if (target.entry === 'jobType') return usageOf(draft, 'jobTypes', target.jobTypeKey);
  if (target.entry === 'pack') return usageOf(draft, 'packs', target.packKey);
  if (target.entry === 'competency') return usageOf(draft, 'competencies', competencyUseKey(target.packKey, name));
  return null;
}
