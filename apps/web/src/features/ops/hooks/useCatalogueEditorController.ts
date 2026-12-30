import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { copyKey } from '../services/copyKey.ts';
import {
  stateOfStatus,
  usedBy,
  type CatalogueSaveResult,
  type DraftModel,
  type EditorViewModel,
  type Refusal,
  type StateForm,
} from '../domain/catalogueEditor.ts';
import { setEntryStateAction } from '../services/editCatalogue.ts';

/**
 * The master data lists' "Change state" (AIV-P2-045, 136, AIV-P1-555): each change is live at once and sends the version
 * the page was loaded with, so a change after another operator's is refused, never overwrites. After it the page reloads;
 * `onSaved` lets a record form leave for its list (Archive).
 */
export function useCatalogueEditorController(
  draft: DraftModel,
  onSaved?: () => void,
  readOnly = false,
): EditorViewModel {
  const router = useRouter();
  const [stateForm, setStateForm] = useState<StateForm | null>(null);
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const close = () => {
    setStateForm(null);
    setError(null);
  };
  const send = async (save: () => Promise<CatalogueSaveResult>) => {
    await run(async () => {
      try {
        const result = await save();
        // A success already carries the new page: the action revalidates it.
        if (result.ok) {
          close();
          onSaved?.();
        } else setError(result);
      } catch {
        setError({ ok: false, error: 'failed' });
      }
    });
  };
  const { version, revision } = draft;

  return {
    draft,
    stateForm,
    error,
    pending,
    copiedKey,
    readOnly,
    onCopyKey: (key) =>
      void copyKey(key).then(
        () => setCopiedKey(key),
        () => setCopiedKey(null),
      ),
    onChangeState: (target, name, status, to) => {
      close();
      setStateForm({
        target,
        name,
        from: stateOfStatus(status),
        // An archived entry has one way on: restore, whatever the caller preset (a form's Archive button).
        to: stateOfStatus(status) === 'archived' ? 'draft' : (to ?? ''),
        reason: '',
        use: usedBy(draft, target, name),
      });
    },
    onStateChange: (patch) => setStateForm((form) => form && { ...form, ...patch }),
    onSave: () =>
      send(() =>
        stateForm
          ? setEntryStateAction({ version, revision, ...stateForm.target, to: stateForm.to, reason: stateForm.reason })
          : Promise.resolve<CatalogueSaveResult>({ ok: false, error: 'failed' }),
      ),
    onClose: close,
    onReload: () => {
      close();
      router.refresh();
    },
  };
}

/** The Archive of a record form: the state dialog preset to archived, leaving for `backHref` once it is saved. */
export function useRecordArchive(draft: DraftModel, backHref: string) {
  const router = useRouter();
  return useCatalogueEditorController(draft, () => router.push(backHref as Route));
}
