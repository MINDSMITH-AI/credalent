import type { ModelChangeRefusal, NewModelChange } from '@credalent/ops';
import { useRef, useState } from 'react';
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
  const [confirming, runConfirm] = usePending();
  // Which opening of the dialog a preview belongs to: one that answers after it closed is dropped.
  const opening = useRef(0);
  return {
    open,
    values,
    preview,
    refused,
    failed,
    added,
    previewing,
    confirming,
    page,
    onPage: setPage,
    onOpenChange: (next: boolean) => {
      if (confirming) return;
      opening.current += 1;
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
        const asked = opening.current;
        try {
          const result = await previewModelChangeEntry(values);
          if (asked !== opening.current) return;
          if (result.refused) setRefused(result.refused);
          else setPreview(result.change ?? null);
        } catch {
          if (asked === opening.current) setFailed(true);
        }
      }),
    onEdit: () => setPreview(null),
    // What is saved is the entry as it was previewed, not what the form holds now.
    onConfirm: async () => {
      if (!preview) return false;
      const saved = await runConfirm(async () => {
        const result = await addModelChangeEntry(preview);
        if (result.refused) {
          setRefused(result.refused);
          setPreview(null);
          return false;
        }
        setOpen(false);
        setAdded(preview.version);
        // The new entry is newest or near it; the first page shows it.
        setPage(0);
        return true;
      });
      return saved ?? false;
    },
  };
}
