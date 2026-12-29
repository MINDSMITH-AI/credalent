import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { CatalogueSaveResult, Refusal } from '../domain/catalogueEditor.ts';
import {
  draftFamilySchema,
  keyFromLabel,
  type FamiliesModel,
  type FamiliesView,
  type FamilyForm,
  type MoveForm,
} from '../domain/families.ts';
import { saveDraftFamilyAction, saveDraftRoleFamilyAction } from '../services/editCatalogue.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

/**
 * The Families page (AIV-P1-556): "Add a family" and "Rename" in one dialog, and "Move role" placing a role in a
 * family. Each save is live at once and names the version the page showed, so a save after another operator's is
 * refused (`stale`); the action revalidates the page.
 */
export function useFamiliesController(model: FamiliesModel): FamiliesView {
  const [form, setForm] = useState<FamilyForm | null>(null);
  const [move, setMove] = useState<MoveForm>({ jobTypeKey: '', family: '' });
  const [error, setError] = useState<Refusal | null>(null);
  const [moveError, setMoveError] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  const { formRef, focusInvalid } = useFocusInvalid();
  const base = { version: model.version, revision: 0 };

  const send = async (
    save: () => Promise<CatalogueSaveResult>,
    onError: (refusal: Refusal | null) => void,
  ): Promise<void> => {
    await run(async () => {
      onError(null);
      try {
        const result = await save();
        if (!result.ok) {
          onError(result);
          return;
        }
        setForm(null);
        setMove({ jobTypeKey: '', family: '' });
      } catch {
        onError({ ok: false, error: 'failed' });
      }
    });
  };

  return {
    model,
    form,
    formRef,
    error,
    move,
    moveError,
    pending,
    onAdd: () => {
      setError(null);
      setForm({ adding: true, key: '', label: '', duplicateReason: '' });
    },
    onRename: (key: string, label: string) => {
      setError(null);
      setForm({ adding: false, key, label, duplicateReason: '' });
    },
    onFormChange: (patch: Partial<FamilyForm>) => {
      setForm((now) => now && { ...now, ...patch });
      // A field's error goes when the operator edits it, or types the key a name could not make.
      setError((now) => (now && now.error !== 'duplicate' && ('label' in patch || 'key' in patch) ? null : now));
    },
    onClose: () => setForm(null),
    onSave: () => {
      if (!form) return null;
      const input = {
        ...base,
        adding: form.adding,
        // A new family's key follows its name unless the operator typed one; it is fixed once saved.
        key: form.key || keyFromLabel(form.label),
        label: form.label,
        ...(form.duplicateReason.trim() && { duplicateReason: form.duplicateReason }),
      };
      const refused = (refusal: Refusal | null) => {
        // With no key typed, a taken key is the name's fault: say it there.
        setError(refusal?.error === 'key_taken' && !form.key ? { ...refusal, field: 'label' } : refusal);
        if (refusal) focusInvalid();
      };
      // The name first: an empty one also makes an empty key, which the operator never typed.
      const issues = draftFamilySchema
        .pick({ key: true, label: true })
        .safeParse({ key: input.key, label: input.label }).error?.issues;
      if (issues) {
        const field = issues.some((issue) => issue.path[0] === 'label') ? 'label' : 'key';
        return Promise.resolve(refused({ ok: false, error: 'invalid', field }));
      }
      return send(() => saveDraftFamilyAction(input), refused);
    },
    onMoveChange: (patch: Partial<MoveForm>) => setMove((now) => ({ ...now, ...patch })),
    onMove: () => send(() => saveDraftRoleFamilyAction({ ...base, ...move }), setMoveError),
  };
}
