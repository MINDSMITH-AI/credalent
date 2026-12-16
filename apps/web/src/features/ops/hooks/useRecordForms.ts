import {
  stateOfStatus,
  type CompetencyRow,
  type DraftModel,
  type JobTypeRow,
  type PackRow,
} from '../domain/catalogueEditor.ts';
import {
  checkCompetency,
  checkJobType,
  checkPack,
  competencySave,
  competencyValuesFor,
  jobTypeSave,
  jobTypeValuesFor,
  newCompetencyValues,
  newJobTypeValues,
  newPackValues,
  packSave,
  packValuesFor,
  type CompetencyValues,
  type JobTypeValues,
  type PackValues,
} from '../domain/catalogueForm.ts';
import { masterDataHref, packHref } from '../domain/masterData.ts';
import { saveDraftCompetencyAction, saveDraftJobTypeAction, saveDraftPackAction } from '../services/editCatalogue.ts';
import { useRecordArchive } from './useCatalogueEditorController.ts';
import { useCatalogueFormController } from './useCatalogueFormController.ts';

// The three master-data record forms (AIV-P1-568): each is its controller plus the state dialog that Archive opens.
// `row` is absent when adding; `entry` is the entry's state, null while adding.

export function usePackForm(draft: DraftModel, row?: PackRow) {
  const back = masterDataHref('industry-packs');
  const previousKey = row?.key ?? null;
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<PackValues>({
    initial: row ? packValuesFor(row) : newPackValues(),
    backHref: back,
    check: (values, mode) => checkPack(draft, previousKey, entry, values, mode),
    send: (values, mode) => saveDraftPackAction(packSave(draft, previousKey, entry, values, mode)),
  });
  return { form, archive: useRecordArchive(draft, back), entry };
}

export function useJobTypeForm(draft: DraftModel, row?: JobTypeRow) {
  const back = masterDataHref('job-types');
  const adding = row === undefined;
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<JobTypeValues>({
    initial: row ? jobTypeValuesFor(draft, row) : newJobTypeValues(draft),
    backHref: back,
    check: (values, mode) => checkJobType(draft, adding, entry, values, mode),
    send: (values, mode) => saveDraftJobTypeAction(jobTypeSave(draft, adding, entry, values, mode)),
  });
  return { form, archive: useRecordArchive(draft, back), entry };
}

export function useCompetencyForm(draft: DraftModel, packKey: string, row?: CompetencyRow) {
  const back = packHref(packKey);
  const at = { packKey, position: row?.position ?? null };
  const entry = row ? stateOfStatus(row.status) : null;
  const form = useCatalogueFormController<CompetencyValues>({
    initial: row ? competencyValuesFor(row) : newCompetencyValues(),
    backHref: back,
    check: (values, mode) => checkCompetency(draft, at, entry, values, mode),
    send: (values, mode) => saveDraftCompetencyAction(competencySave(draft, at, entry, values, mode)),
  });
  return { form, archive: useRecordArchive(draft, back), entry };
}
