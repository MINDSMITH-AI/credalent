import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useDirectUpload } from '@/features/files';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { usePolling } from '@/features/polling';
import {
  addedOf,
  asking,
  pairOf,
  toChoices,
  completeMapping,
  isWaiting,
  POLL_MS,
  type Added,
  type Answer,
  type Answers,
  type SheetActionError,
  type SheetField,
  type SheetImportView,
} from '../domain/sheetImport.ts';
import * as actions from '../services/sheetImport.ts';

/**
 * One sheet import on a job (AIV-P1-103): the file uploaded through the files module, then the import started and its
 * id put in the URL; the page reloads while the worker reads it, the recruiter confirms the mapping, the page reloads
 * while the worker checks the rows and fetches the CV links, and "Add N people to this job" adds them. `view` is the
 * page's read of the import, null before one is started.
 */
export function useSheetImportController(
  jobId: string,
  view: SheetImportView | null,
  services = actions,
  /** Called once an import has started, by a caller that is not the sheet's own page (the Add CVs dialog). */
  onStarted?: () => void,
) {
  const upload = useDirectUpload('candidate_sheet', {}, jobId);
  const router = useRouter();
  const started = useRef<string | null>(null);
  // Bumped by a reset: an import still starting then neither navigates nor shows its refusal.
  const resets = useRef(0);
  const onStartedRef = useRef(onStarted);
  useEffect(() => {
    onStartedRef.current = onStarted;
  });
  const [mapping, setMapping] = useState(view?.mapping ?? null);
  // The import and its step: the header row arrives with `mapping` after `reading` (AIV-P1-172), so a step change on a
  // refresh reseeds the proposal too, not only another import.
  const step = view && `${view.id}:${view.status}`;
  const [mappingOf, setMappingOf] = useState(step);
  const [confirmed, setConfirmed] = useState(false);
  // Counted before adding: once added, the stored import no longer holds its rows (AGENTS.md 1.9).
  const [added, setAdded] = useState<Added | null>(null);
  // What the recruiter chose for each row that matches two people (AIV-P1-789): nothing is preselected.
  const [answers, setAnswers] = useState<Answers>({});
  // Rows the last confirm found changed since the check was read.
  const [changedRows, setChangedRows] = useState<readonly number[]>([]);
  const [error, setError] = useState<SheetActionError | null>(null);
  const [pending, startTransition] = useTransition();

  // Another import, or another step of this one, arrived: start from its mapping and an unticked box.
  if (step !== mappingOf) {
    setMappingOf(step);
    setMapping(view?.mapping ?? null);
    setConfirmed(false);
    setAnswers({});
    setChangedRows([]);
  }

  const status = view?.status;
  usePolling(isWaiting(status), () => router.refresh(), POLL_MS);

  // Once per clean upload: start the import and keep its id in the URL, so a reload finds it.
  useEffect(() => {
    if (upload.state.phase !== 'done' || started.current === upload.state.fileId) return;
    const fileId = (started.current = upload.state.fileId);
    const mine = resets.current;
    startTransition(async () => {
      const result = await services
        .startSheetImport({ jobId, fileId })
        .catch(() => ({ ok: false, error: 'failed' }) as const);
      if (resets.current !== mine) return;
      if (!result.ok) return setError(result.error);
      const href = `${jobPageHref(jobId, 'import')}/sheet?import=${result.sheetImportId}` as Route;
      // From another page the step back stays; on the sheet's own page the file chooser is replaced.
      if (onStartedRef.current) router.push(href);
      else router.replace(href);
      onStartedRef.current?.();
    });
  }, [upload.state, jobId, router, services]);

  const submittable = mapping && completeMapping(mapping);

  return {
    view,
    upload: upload.state,
    accept: upload.accept,
    onSelectFile(file: File) {
      setError(null);
      void upload.onSelect(file);
    },
    mapping,
    onMappingChange(field: SheetField, column: number | null) {
      setError(null);
      setMapping((current) => current && { ...current, [field]: column });
    },
    canConfirmMapping: Boolean(submittable) && !pending,
    onConfirmMapping() {
      if (!view || !submittable) return;
      startTransition(async () => {
        const result = await services
          .confirmSheetMapping({ sheetImportId: view.id, mapping: submittable })
          .catch(() => ({ ok: false, error: 'failed' }) as const);
        if (!result.ok) return setError(result.error);
        router.refresh();
      });
    },
    confirmed,
    onConfirmedChange: setConfirmed,
    answers,
    onAnswer(row: number, answer: Answer) {
      const asked = view && asking(view, {}).find((r) => r.row === row);
      if (asked) setAnswers((given) => ({ ...given, [row]: { answer, of: pairOf(asked.match) } }));
      setChangedRows((rows) => rows.filter((r) => r !== row));
    },
    changedRows,
    /** The preview's confirm: rejects on a refusal, so the preview says nothing changed. */
    async onAdd() {
      if (!view) return;
      setChangedRows([]);
      const outcome = addedOf(view, answers);
      const choices = toChoices(view, answers);
      const result = await services.addSheetImport({
        sheetImportId: view.id,
        rightToProcessConfirmed: true,
        ...(choices.length > 0 && { choices }),
      });
      if (!result.ok) {
        const rows = result.rows ?? [];
        if (rows.length) {
          // Their choice is asked again, on the records as they are now.
          setChangedRows(rows);
          setAnswers((given) =>
            Object.fromEntries(Object.entries(given).filter(([row]) => !rows.includes(Number(row)))),
          );
          router.refresh();
        }
        throw new Error(result.error);
      }
      setAdded(outcome);
      router.refresh();
    },
    added,
    /** Forgets the chosen file without leaving the page. */
    // shortcut: a sheet already stored stays in storage, as on the sheet's own page; sweep unattached files (AIV-P1-530).
    onReset() {
      resets.current++;
      upload.reset();
      setError(null);
    },
    /** Back to choosing a file; the abandoned import adds nobody. */
    onStartOver() {
      upload.reset();
      setError(null);
      router.replace(`${jobPageHref(jobId, 'import')}/sheet` as Route);
    },
    pending,
    error,
  };
}

export type SheetImportController = ReturnType<typeof useSheetImportController>;
