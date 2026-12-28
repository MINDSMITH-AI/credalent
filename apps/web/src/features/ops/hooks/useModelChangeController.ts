import type { ModelChangeRefusal, NewModelChange } from '@credalent/ops';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { addModelChangeEntry, previewModelChangeEntry } from '../services/modelChanges.ts';

const EMPTY: NewModelChange = { version: '', releasedOn: '', sentence: '', templateVersions: [] };

/**
 * "Add a change" (AIV-P5-073): the form, then the entry as it will appear, then Confirm. The server checks both steps;
 * preview writes nothing. Also which page of the log is shown.
 */
export function useModelChangeController() {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(EMPTY);
  const [preview, setPreview] = useState<NewModelChange | null>(null);
  const [refused, setRefused] = useState<ModelChangeRefusal | null>(null);
  const [failed, setFailed] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [previewing, run] = usePending();
  return {
    open,
    values,
    preview,
    refused,
    failed,
    added,
    previewing,
    page,
    onPage: setPage,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) return;
      setValues(EMPTY);
      setPreview(null);
      setRefused(null);
      setFailed(false);
      setAdded(null);
    },
    onChange: (patch: Partial<NewModelChange>) => {
      setValues((now) => ({ ...now, ...patch }));
      setRefused(null);
    },
    onPreview: () =>
      void run(async () => {
        setFailed(false);
        try {
          const result = await previewModelChangeEntry(values);
          if (result.refused) setRefused(result.refused);
          else setPreview(result.change ?? null);
        } catch {
          setFailed(true);
        }
      }),
    onEdit: () => setPreview(null),
    onConfirm: async () => {
      const result = await addModelChangeEntry(values);
      if (result.refused) {
        setRefused(result.refused);
        setPreview(null);
        return false;
      }
      setOpen(false);
      setAdded(values.version);
      // The new entry is newest or near it; the first page shows it.
      setPage(0);
      return true;
    },
  };
}
