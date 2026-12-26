import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ShownMonth } from '../domain/book.ts';
import {
  changesOf,
  draftOf,
  readDraft,
  type MonthErrors,
  type MonthFormActions,
  type MonthSaveResult,
} from '../domain/monthForm.ts';
import { addMonths, monthOf, monthsTo } from '../domain/months.ts';
import { saveMonthFigures } from '../services/month.ts';

const without = (errors: MonthErrors, key: keyof MonthErrors): MonthErrors =>
  Object.fromEntries(Object.entries(errors).filter(([id]) => id !== key));

/** `months` is every stored month, example ones too: the form must never start empty over a stored month. */
export function useMonthFormController(months: ShownMonth[], today: string): MonthFormActions {
  const current = monthOf(today);
  const storedOf = (month: string) => months.find((m) => m.month === month);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftOf(current, storedOf(current)));
  const [errors, setErrors] = useState<MonthErrors>({});
  const [failure, setFailure] = useState<NonNullable<MonthSaveResult['error']> | null>(null);
  const [preview, setPreview] = useState<MonthFormActions['preview']>(null);
  const [busy, run] = usePending();
  const stored = storedOf(draft.month);

  const show = (month: string) => {
    setDraft(draftOf(month, storedOf(month)));
    setErrors({});
    setFailure(null);
    setPreview(null);
  };

  return {
    open,
    draft,
    // Two years back and, for goals set ahead, three months on; and any month already stored.
    monthOptions: [...new Set([...monthsTo(addMonths(current, 3), 27), ...months.map((m) => m.month)])]
      .toSorted()
      .toReversed(),
    example: stored?.example ?? false,
    errors,
    failure,
    preview,
    busy,
    onOpenChange(next) {
      if (busy) return;
      // Opened afresh, on what is stored now.
      if (next) show(current);
      setOpen(next);
    },
    onMonth: show,
    onValue(id, text) {
      setDraft((old) => ({ ...old, values: { ...old.values, [id]: text } }));
      setErrors((old) => without(old, id));
    },
    onReason(reason) {
      setDraft((old) => ({ ...old, reason }));
      setErrors((old) => without(old, 'reason'));
    },
    onReview() {
      const { fields, errors: found } = readDraft(draft);
      setFailure(null);
      setErrors(found);
      if (Object.keys(found).length === 0) setPreview(changesOf(stored, fields));
    },
    onBack: () => setPreview(null),
    onSave: () =>
      void run(async () => {
        setFailure(null);
        const result: MonthSaveResult = await saveMonthFigures(draft).catch(() => ({ error: 'failed' as const }));
        if (!result.errors && !result.error) {
          setOpen(false);
          return;
        }
        // A refused or failed save keeps the typed text.
        setErrors(result.errors ?? {});
        setFailure(result.error ?? null);
        if (result.errors) setPreview(null);
      }),
  };
}
