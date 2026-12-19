import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useLeaveGuard } from '@/features/forms';
import type { CatalogueSaveResult, Refusal } from '../domain/catalogueEditor.ts';
import { isDirty, type Problems, type RecordFormView, type SaveMode } from '../domain/catalogueForm.ts';

type Config<V> = {
  initial: V;
  /** Where Cancel goes, and where a save leaves for: the list the record is in. */
  backHref: string;
  check: (values: V, mode: SaveMode) => Problems;
  send: (values: V, mode: SaveMode) => Promise<CatalogueSaveResult>;
};

/**
 * One master-data record form (DESIGN.md Forms): values, errors shown on blur and on submit (never per keystroke, kept
 * values), focus on the first invalid field after a failed submit, "Unsaved changes" and the leave guard. A save is live
 * at once; after it the form leaves for its list.
 */
export function useCatalogueFormController<V extends object>({
  initial,
  backHref,
  check,
  send,
}: Config<V>): RecordFormView<V> {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<V>(initial);
  const [shown, setShown] = useState<Problems>({});
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, setPending] = useState<SaveMode | null>(null);
  const [saved, setSaved] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const dirty = !saved && isDirty(initial, values);
  const guard = useLeaveGuard(dirty);

  // After the errors are on the page, so aria-invalid is set: the first invalid control in reading order, or a group
  // with no control of its own to mark (data-invalid, the job type's competency table).
  useEffect(() => {
    if (focusTick > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [focusTick]);

  return {
    formRef,
    values,
    shown,
    refusal,
    pending,
    dirty,
    guard,
    onChange: (patch: Partial<V>) => {
      const edited = Object.keys(patch);
      setValues((v) => ({ ...v, ...patch }));
      // An error clears when its field is edited, and none appears while typing.
      setShown((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !edited.includes(k.split('.')[0] ?? k))));
      setRefusal((r) => (r?.field && edited.includes(r.field) ? null : r));
    },
    onBlur: (field: string) => {
      if (check(values, 'draft')[field]) setShown((s) => ({ ...s, [field]: true }));
    },
    onCancel: () => guard.leaveTo(backHref),
    onSubmit: async (mode: SaveMode) => {
      const problems = check(values, mode);
      setRefusal(null);
      setShown(problems);
      if (Object.keys(problems).length > 0) return setFocusTick((n) => n + 1);
      setPending(mode);
      try {
        const result = await send(values, mode);
        if (result.ok) {
          setSaved(true);
          router.push(backHref as Route);
          return;
        }
        setRefusal(result);
        setFocusTick((n) => n + 1);
      } catch {
        setRefusal({ ok: false, error: 'failed' });
      } finally {
        setPending(null);
      }
    },
  };
}
