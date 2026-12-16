import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { copyKey } from '../services/copyKey.ts';
import {
  competencyFormFor,
  jobTypeFormFor,
  jobTypeInput,
  newCompetencyForm,
  newJobTypeForm,
  newPackForm,
  packFormFor,
  reasonOrUndefined,
  stateOfStatus,
  toggleJobType,
  type CatalogueSaveResult,
  type CompetencyForm,
  type DraftModel,
  type EditorViewModel,
  type JobTypeForm,
  type PackForm,
  type Refusal,
  type StateForm,
} from '../domain/catalogueEditor.ts';
import {
  retireDraftEntryAction,
  saveDraftCompetencyAction,
  saveDraftJobTypeAction,
  saveDraftPackAction,
  setEntryStateAction,
} from '../services/editCatalogue.ts';

/**
 * Editing master data (AIV-P2-045, 136): each save sends the version the page was loaded with and is live at once, so a
 * save after another operator's is refused, never overwrites; after a save the page reloads.
 */
export function useCatalogueEditorController(draft: DraftModel): EditorViewModel {
  const router = useRouter();
  const [packForm, setPackForm] = useState<PackForm | null>(null);
  const [competencyForm, setCompetencyForm] = useState<CompetencyForm | null>(null);
  const [jobTypeForm, setJobTypeForm] = useState<JobTypeForm | null>(null);
  const [stateForm, setStateForm] = useState<StateForm | null>(null);
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, setPending] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const open = (pack: PackForm | null, competency: CompetencyForm | null, jobType: JobTypeForm | null = null) => {
    setPackForm(pack);
    setCompetencyForm(competency);
    setJobTypeForm(jobType);
    setStateForm(null);
    setError(null);
  };
  const send = async (save: () => Promise<CatalogueSaveResult>) => {
    setPending(true);
    try {
      const result = await save();
      // A success already carries the new page: the action revalidates it.
      if (result.ok) open(null, null);
      else setError(result);
    } catch {
      setError({ ok: false, error: 'failed' });
    } finally {
      setPending(false);
    }
  };
  const { version, revision } = draft;

  return {
    draft,
    packForm,
    competencyForm,
    jobTypeForm,
    stateForm,
    error,
    pending,
    copiedKey,
    onCopyKey: (key) =>
      void copyKey(key).then(
        () => setCopiedKey(key),
        () => setCopiedKey(null),
      ),
    onAddPack: () => open(newPackForm(), null),
    onEditPack: (pack) => open(packFormFor(pack), null),
    onPackChange: (patch) => setPackForm((form) => form && { ...form, ...patch }),
    onAddCompetency: (packKey) => open(null, newCompetencyForm(packKey)),
    onEditCompetency: (packKey, row) => open(null, competencyFormFor(packKey, row)),
    onCompetencyChange: (patch) => setCompetencyForm((form) => form && { ...form, ...patch }),
    onToggleJobType: (list, key) => setCompetencyForm((form) => form && toggleJobType(form, list, key)),
    onAddJobType: () => open(null, null, newJobTypeForm(draft)),
    onEditJobType: (row) => open(null, null, jobTypeFormFor(draft, row)),
    onJobTypeChange: (patch) => setJobTypeForm((form) => form && { ...form, ...patch }),
    onRetireJobType: (jobTypeKey) =>
      send(() => retireDraftEntryAction({ version, revision, entry: 'jobType', jobTypeKey })),
    onChangeState: (target, name, status) => {
      open(null, null);
      setStateForm({ target, name, from: stateOfStatus(status), to: '', reason: '' });
    },
    onStateChange: (patch) => setStateForm((form) => form && { ...form, ...patch }),
    onSave: () =>
      send(() => {
        if (stateForm)
          return setEntryStateAction({
            version,
            revision,
            ...stateForm.target,
            to: stateForm.to,
            reason: stateForm.reason,
          });
        if (jobTypeForm) return saveDraftJobTypeAction(jobTypeInput(draft, jobTypeForm));
        if (packForm) {
          const { previousKey, key, label, duplicateReason } = packForm;
          return saveDraftPackAction({
            version,
            revision,
            previousKey,
            key: key.trim(),
            label,
            duplicateReason: reasonOrUndefined(duplicateReason),
          });
        }
        if (!competencyForm) return Promise.resolve<CatalogueSaveResult>({ ok: false, error: 'failed' });
        return saveDraftCompetencyAction({
          version,
          revision,
          ...competencyForm,
          duplicateReason: reasonOrUndefined(competencyForm.duplicateReason),
        });
      }),
    onClose: () => open(null, null),
    onReload: () => {
      open(null, null);
      router.refresh();
    },
    onRetire: (packKey, position) =>
      send(() =>
        retireDraftEntryAction(
          position === undefined
            ? { version, revision, entry: 'pack', packKey }
            : { version, revision, entry: 'competency', packKey, position },
        ),
      ),
  };
}
