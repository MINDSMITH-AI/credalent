import {
  stateOfStatus,
  type SkillRow,
  type CompetencyRow,
  type DraftModel,
  type JobTypeRow,
  type PackRow,
  type PlatformCompetencyRow,
} from '../domain/catalogueEditor.ts';
import {
  checkCompetency,
  checkJobType,
  checkPack,
  checkPlatformCompetency,
  competencySave,
  competencyValuesFor,
  jobTypeSave,
  jobTypeValuesFor,
  newCompetencyValues,
  newJobTypeValues,
  newPackValues,
  newPlatformCompetencyValues,
  packSave,
  packValuesFor,
  platformCompetencySave,
  platformCompetencyValuesFor,
  type CompetencyValues,
  type JobTypeValues,
  type PackValues,
  type PlatformCompetencyValues,
} from '../domain/catalogueForm.ts';
import { masterDataHref, packHref, skillReviewHref } from '../domain/masterData.ts';
import {
  checkSkill,
  newSkillValues,
  skillSave,
  skillValuesFor,
  type SkillProposalSeed,
  type SkillValues,
} from '../domain/skillForm.ts';
import {
  saveDraftCompetencyAction,
  saveDraftJobTypeAction,
  saveDraftPackAction,
  saveDraftSkillAction,
  savePlatformCompetencyAction,
} from '../services/editCatalogue.ts';
import { useRecordArchive } from './useCatalogueEditorController.ts';
import { useCatalogueFormController } from './useCatalogueFormController.ts';

// The master-data record forms (AIV-P1-568): each is its controller plus the state dialog that Archive opens.
// `row` is absent when adding; `entry` is the entry's state, null while adding.

export function usePackForm(draft: DraftModel, row?: PackRow) {
  const back = masterDataHref('industry-packs');
  const previousKey = row?.key ?? null;
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<PackValues>({
    initial: row ? packValuesFor(row) : newPackValues(),
    backHref: back,
    check: (values, reasonNeeded) => checkPack(draft, previousKey, entry, values, reasonNeeded),
    send: (values) => saveDraftPackAction(packSave(draft, previousKey, entry, values)),
  });
  return { form: { ...form, asks: draft.asks ?? false }, archive: useRecordArchive(draft, back), entry };
}

export function useJobTypeForm(draft: DraftModel, row?: JobTypeRow) {
  const back = masterDataHref('job-types');
  const adding = row === undefined;
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<JobTypeValues>({
    initial: row ? jobTypeValuesFor(draft, row) : newJobTypeValues(draft),
    backHref: back,
    check: (values, reasonNeeded) => checkJobType(draft, adding, entry, values, reasonNeeded),
    send: (values) => saveDraftJobTypeAction(jobTypeSave(draft, adding, entry, values)),
  });
  return { form: { ...form, asks: draft.asks ?? false }, archive: useRecordArchive(draft, back), entry };
}

export function useCompetencyForm(draft: DraftModel, packKey: string, row?: CompetencyRow) {
  const back = packHref(packKey);
  const at = { packKey, position: row?.position ?? null };
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<CompetencyValues>({
    initial: row ? competencyValuesFor(row) : newCompetencyValues(),
    backHref: back,
    check: (values, reasonNeeded) => checkCompetency(draft, at, entry, values, reasonNeeded),
    send: (values) => saveDraftCompetencyAction(competencySave(draft, at, entry, values)),
  });
  return { form: { ...form, asks: draft.asks ?? false }, archive: useRecordArchive(draft, back), entry };
}

/** A platform competency with its linked skills (AIV-P1-683). */
export function usePlatformCompetencyForm(draft: DraftModel, row?: PlatformCompetencyRow) {
  const back = masterDataHref('competencies');
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<PlatformCompetencyValues>({
    initial: row ? platformCompetencyValuesFor(row) : newPlatformCompetencyValues(),
    backHref: back,
    check: (values, reasonNeeded) => checkPlatformCompetency(draft, row, entry, values, reasonNeeded),
    send: (values) => savePlatformCompetencyAction(platformCompetencySave(draft, row, entry, values)),
  });
  return { form: { ...form, asks: draft.asks ?? false }, archive: useRecordArchive(draft, back), entry };
}

/** A skill (AIV-P1-558); `seed` is the queue proposal this save approves, which also decides where the form leaves for. */
export function useSkillForm(draft: DraftModel, row?: SkillRow, seed?: SkillProposalSeed) {
  const back = seed ? skillReviewHref : masterDataHref('skills');
  const adding = row === undefined;
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<SkillValues>({
    initial: row ? skillValuesFor(row) : newSkillValues(seed),
    backHref: back,
    check: (values, reasonNeeded) => checkSkill(draft, adding, entry, values, reasonNeeded, seed?.id),
    send: (values) => saveDraftSkillAction(skillSave(draft, adding, entry, values, seed?.id)),
  });
  return {
    form: { ...form, asks: draft.asks ?? false },
    archive: useRecordArchive(draft, masterDataHref('skills')),
    entry,
  };
}
