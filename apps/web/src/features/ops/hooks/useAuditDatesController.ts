import { useState, type FormEvent, type MouseEvent } from 'react';
import { badDays, type BadDays } from '../domain/audit.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

/**
 * From and To are read at submit: one that is not a day stops the submit, so the typed text stays on its field and never
 * reaches the address. `refused` is what the server marked in a hand-typed address, for the page at `query`.
 */
export function useAuditDatesController(query: string, refused: BadDays = {}) {
  const [checked, setChecked] = useState<{ query: string; bad: BadDays } | null>(null);
  const { formRef, focusInvalid } = useFocusInvalid();
  return {
    formRef,
    invalid: checked?.query === query ? checked.bad : refused,
    onSubmit(event: FormEvent<HTMLFormElement>) {
      const typed = new FormData(event.currentTarget);
      const bad = badDays({ from: typed.get('from'), to: typed.get('to') });
      if (!bad.from && !bad.to) return setChecked(null);
      event.preventDefault();
      setChecked({ query, bad });
      focusInvalid();
    },
    /** "Clear filters" also empties what was typed when the address does not change. */
    onClear(event: MouseEvent<HTMLElement>) {
      setChecked(null);
      event.currentTarget.closest('form')?.reset();
    },
  };
}
