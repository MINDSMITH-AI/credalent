import { useState, useTransition } from 'react';
import type { SavedAnswer, SavedAnswersView, SupportFailure } from '../domain/support.ts';
import { removeAnswer, saveAnswer } from '../services/support.ts';

/** The team's saved answers: the dialog, its form (empty for a new one, filled to edit) and the page of its list. */
export function useSavedAnswersController(): SavedAnswersView {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<SavedAnswer>({ id: '', title: '', text: '' });
  const [page, setPage] = useState(0);
  const [error, setError] = useState<SupportFailure | null>(null);
  const [pending, start] = useTransition();
  const reset = () => {
    setForm({ id: '', title: '', text: '' });
    setError(null);
  };
  const run = (work: () => Promise<{ error?: SupportFailure }>) =>
    start(async () => {
      try {
        const result = await work();
        if (result.error) setError(result.error);
        else reset();
      } catch {
        setError('failed');
      }
    });
  return {
    open,
    form,
    page,
    error,
    pending,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) reset();
    },
    onPage: setPage,
    onFormChange: setForm,
    onEdit: (answer: SavedAnswer) => {
      setForm(answer);
      setError(null);
    },
    onCancelEdit: reset,
    // The id is made once per answer, so a second press saves the same one.
    onSave: () => {
      const id = form.id || crypto.randomUUID();
      setForm({ ...form, id });
      run(() => saveAnswer({ ...form, id }));
    },
    onRemove: (id: string) => run(() => removeAnswer(id)),
  };
}
