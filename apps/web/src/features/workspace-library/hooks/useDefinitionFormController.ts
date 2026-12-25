import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useLeaveGuard } from '@/features/forms';
import { usePending } from '@/features/pending';
import {
  check,
  isDirty,
  toInput,
  type DefinitionIdentity,
  type DefinitionValues,
  type PlatformValues,
  type Problems,
} from '../domain/definitionForm.ts';
import { saveDefinition } from '../services/saveLibrary.ts';
import type { Refusal } from '../domain/outcome.ts';

type Config = {
  identity: DefinitionIdentity;
  initial: DefinitionValues;
  /** What the platform says, for an override to start from; null for a private definition. */
  platform: PlatformValues | null;
  /** Where Cancel goes, and where a save leaves for: the library. */
  backHref: string;
};

/**
 * One definition's page form (DESIGN.md Forms): values, errors shown on blur and on submit (never per keystroke, kept
 * values), focus on the first invalid field after a failed submit, "Unsaved changes" and the leave guard. After a save
 * the form leaves for the library.
 */
export function useDefinitionFormController({ identity, initial, platform, backHref }: Config) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(initial);
  const [shown, setShown] = useState<Problems>({});
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  const [saved, setSaved] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const dirty = !saved && isDirty(initial, values);
  const guard = useLeaveGuard(dirty);

  // After the errors are on the page, so aria-invalid is set: the first invalid control in reading order.
  useEffect(() => {
    if (focusTick > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  return {
    formRef,
    values,
    shown,
    refusal,
    pending,
    dirty,
    guard,
    onChange: (patch: Partial<DefinitionValues>) => {
      setValues((v) => ({ ...v, ...patch }));
      // An error clears when its field is edited, and none appears while typing.
      setShown((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !(k in patch))));
      setRefusal(null);
    },
    onBlur: (field: keyof Problems) => {
      if (check(toInput(identity, values, platform))[field]) setShown((s) => ({ ...s, [field]: true }));
    },
    onCancel: () => guard.leaveTo(backHref),
    onSubmit: async () => {
      const input = toInput(identity, values, platform);
      const problems = check(input);
      setRefusal(null);
      setShown(problems);
      if (Object.keys(problems).length > 0) return setFocusTick((n) => n + 1);
      await run(async () => {
        try {
          const result = await saveDefinition(input);
          if (result.ok) {
            setSaved(true);
            router.push(backHref as Route);
            return;
          }
          setRefusal(result.error);
        } catch {
          setRefusal('failed');
        }
      });
    },
  };
}
