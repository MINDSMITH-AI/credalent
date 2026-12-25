import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '@/features/files';
import { useSheetImportController } from '@/features/sheet-import';
import { acceptFor } from '@/features/files/domain/files.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { summariseCheck, withinList, type CvRow, type SheetPick, type UploadSource } from '../domain/addApplicants.ts';
import { MAX_PICK_CVS, refused, sortFolder, type Picked } from '../domain/pickCvs.ts';
import { addApplicants, checkCvs, discardCvs } from '../services/addApplicants.ts';
import { isZip, openZip } from '../services/openZip.ts';
import { useCvChecks } from './useCvChecks.ts';
import { useCvPickNotes } from './useCvPickNotes.ts';
import { useCvSaves } from './useCvSaves.ts';
import { useCvUploads } from './useCvUploads.ts';

// One object for every render: the check's effect depends on it, so a fresh default would rerun it on each render.
const SERVICES = { addApplicants, checkCvs, discardCvs, uploadFile };

/**
 * The Add CVs dialog for one job (AIV-P1-019, AIV-P1-165): several CVs per pick, each uploaded (`useCvUploads`) and
 * listed by its name with its own result, checked (`useCvChecks`), then the clean ones filed with the chosen source
 * (`useCvSaves`). A pick may be a zip or a folder, opened in the browser (AIV-P2-166). The file names stay in the
 * browser for the list only, and nothing is added until the recruiter confirms. `max` is how many CVs may wait on the
 * list: a CV upload link takes one save only.
 */
export function useAddApplicantsController(jobId: string, services = SERVICES, max = MAX_PICK_CVS) {
  // The dialog's "CSV / Excel" tab: the sheet is uploaded here, then its own page takes over (mapping and check).
  const [mode, setMode] = useState<'cv' | 'sheet'>('cv');
  const sheet = useSheetImportController(jobId, null, undefined, () => onOpenChange(false));
  const keys = useRef(0);
  const [open, setOpen] = useState(false);
  // No default: the recruiter says where these CVs came from (AIV-P1-165).
  const [source, setSource] = useState<UploadSource | null>(null);
  const [rows, setRows] = useState<CvRow[]>([]);
  // The list as last drawn, for a zip that finishes opening after other changes to it.
  const listed = useRef(rows);
  useEffect(() => {
    listed.current = rows;
  });
  // Ticked once, it stays ticked for this dialog session, every save a batch of its own; reopened, it is unticked.
  const [confirmed, setConfirmed] = useState(false);
  const uploads = useCvUploads(jobId, services, setRows);
  const picks = useCvPickNotes(uploads.session);
  const saves = useCvSaves(jobId, services, max, uploads, setRows);
  const checks = useCvChecks(jobId, services, rows, setRows, uploads.session, saves.onThrown);
  const { pending } = saves;

  const ready = rows.flatMap((r) =>
    r.upload.phase === 'done' && !r.added ? [{ key: r.key, fileId: r.upload.fileId }] : [],
  );
  // The rows the next save is about: not yet added (AIV-P1-111's status line).
  const unsaved = rows.filter((r) => !r.added);
  const busy = rows.some(
    (r) => r.upload.phase === 'idle' || r.upload.phase === 'uploading' || r.upload.phase === 'checking',
  );

  /** A pick or a retry: the last save's result and a refused check go, and the uploads start. */
  function enqueue(files: { key: string; file: File }[]) {
    saves.clear();
    checks.clearError();
    uploads.enqueue(files);
  }

  function onOpenChange(next: boolean) {
    // Not while saving: a later save could fail with nobody there to see it (AIV-P2-166).
    if (!next && pending) return;
    setOpen(next);
    if (!next) {
      setMode('cv');
      sheet.onReset();
      uploads.end();
      setSource(null);
      setRows([]);
      picks.reset();
      setConfirmed(false);
      saves.reset();
      checks.reset();
    }
  }

  /** Lists these files after the `current` rows and starts their uploads. */
  function addFiles(files: File[], current: CvRow[]) {
    const { take, over: left } = withinList(files, current, max);
    const picked = take.map((file) => ({ key: String(keys.current++), file }));
    const added: CvRow[] = picked.map(({ key, file }) => ({ key, name: file.name, upload: { phase: 'idle' } }));
    // Also at once, so a second zip opened before the next render counts these.
    listed.current = [...current, ...added];
    setRows((list) => [...list, ...added]);
    picks.addOver(left);
    enqueue(picked);
  }

  /** What a zip or folder gave: its CVs on the list, and what was left out under it. */
  function addPicked(picked: Picked, name = '') {
    picks.note(picked, name);
    if (picked.cvs.length) addFiles(picked.cvs, listed.current);
  }

  /** Files picked as they are: CVs go on the list, each zip is opened. */
  function pickFiles(files: File[], current: CvRow[]) {
    const direct = files.filter((file) => !isZip(file.name));
    if (direct.length) addFiles(direct, current);
    for (const zip of files.filter((file) => isZip(file.name)))
      picks.whenRead(openZip(zip), (picked) => addPicked(picked, zip.name));
  }

  return {
    open,
    onOpenChange,
    mode,
    onModeChange: (value: string) => setMode(value as 'cv' | 'sheet'),
    source: source ?? '',
    onSourceChange: (value: string) => setSource(value as UploadSource),
    accept: `${acceptFor('cv')},.zip`,
    max,
    leftOut: picks.leftOut,
    pickErrors: picks.pickErrors,
    opening: picks.opening,
    onSelectCvs(files: File[]) {
      picks.newPick();
      pickFiles(files, rows);
    },
    /** A chosen or dropped folder's files with their paths, once read; a rejection means it could not be. */
    onSelectFolder(reading: Promise<{ file: File; path: string }[]>) {
      picks.newPick();
      picks.whenRead(
        reading,
        (files) => {
          // A file dropped beside the folder has no folder in its path: it is picked as it is.
          const inFolder = files.filter((f) => f.path.includes('/'));
          const loose = files.filter((f) => !f.path.includes('/')).map((f) => f.file);
          if (inFolder.length || !loose.length) addPicked(sortFolder(inFolder));
          if (loose.length) pickFiles(loose, listed.current);
        },
        () => addPicked(refused('folderUnreadable')),
      );
    },
    // An upload that did not finish (the network, storage) goes again; the other rows keep their state (AIV-P1-267).
    onRetry(key: string) {
      const file = uploads.chosen(key);
      if (!file) return;
      setRows((list) => list.map((r) => (r.key === key ? { ...r, upload: { phase: 'idle' } } : r)));
      enqueue([{ key, file }]);
    },
    rows,
    over: picks.over,
    readyCount: ready.length,
    unsavedCount: unsaved.length,
    failedCount: unsaved.filter((r) => r.upload.phase === 'error').length,
    // A failed row goes on Remove (AIV-P1-111), or "Try again" when its upload did not finish (onRetry).
    onRemove(key: string) {
      uploads.remove(
        key,
        rows.find((r) => r.key === key),
      );
      setRows((list) => list.filter((r) => r.key !== key));
    },
    confirmed,
    onConfirmedChange: setConfirmed,
    check: summariseCheck(rows),
    // A ready CV without its check is being checked, or waits for the round in flight.
    checking: checks.unchecked > 0 && !checks.checkError,
    checkError: checks.checkError,
    // CVs already clean can be saved while others are still uploading, once the ready ones are checked; each save takes
    // the ready ones.
    canSubmit: ready.length > 0 && checks.unchecked === 0 && source !== null && confirmed && !pending,
    pending,
    result: saves.result,
    failure: saves.failure,
    sheet: {
      accept: sheet.accept,
      upload: sheet.upload,
      error: sheet.error,
      pending: sheet.pending,
      onSelectFile: sheet.onSelectFile,
    } as SheetPick | undefined,
    // After a save, with nothing new waiting, the one primary action is the ranking (AIV-P1-165).
    rankingHref:
      rows.some((r) => r.added) && ready.length === 0 && !busy && !picks.opening
        ? jobPageHref(jobId, 'candidates')
        : null,
    onSubmit() {
      if (source) saves.submit(rows, source);
    },
  };
}

export type AddApplicantsController = ReturnType<typeof useAddApplicantsController>;
