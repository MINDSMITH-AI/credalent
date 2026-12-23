import { MAX_BATCH_ARRIVALS, saveBatchId } from '@credalent/intake';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '@/features/files';
import { useSheetImportController } from '@/features/sheet-import';
import { acceptFor, type DirectUpload } from '@/features/files/domain/files.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { saveFailure, type SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  alreadyFiled,
  inSaves,
  summariseCheck,
  withinList,
  type AddApplicantsResult,
  type CheckCvsResult,
  type CvRow,
  type SheetPick,
  type UploadSource,
} from '../domain/addApplicants.ts';
import { MAX_PICK_CVS, refused, sortFolder, type LeftOut, type Picked, type PickRefusal } from '../domain/pickCvs.ts';
import { addApplicants, checkCvs, discardCvs } from '../services/addApplicants.ts';
import { isZip, openZip } from '../services/openZip.ts';

// A few uploads at a time: each is a handful of server actions plus a status poll every 2 s, and Next.js runs a tab's
// server actions one after another, so 30 at once would queue every other request of the tab behind them. One queue
// serves every pick of the dialog session, so a second pick does not double it.
// shortcut: a slot is held through the malware scan's polling, so with scanning on 30 CVs take about ten scan rounds;
// CVs already clean can be saved meanwhile. Free the slot once the file is stored if pilot uploads prove slow.
const AT_ONCE = 3;

// One object for every render: the check's effect depends on it, so a fresh default would rerun it on each render.
const SERVICES = { addApplicants, checkCvs, discardCvs, uploadFile };

/**
 * The Add CVs dialog for one job (AIV-P1-019, AIV-P1-165): several CVs per pick, each uploaded straight to Blob storage
 * through the files module and listed by its name with its own result, then the clean ones filed with the chosen
 * source in saves of up to 200. A pick may be a zip or a folder, opened in the browser (AIV-P2-166). The file names stay
 * in the browser for the list only. Each clean CV is checked before it can be added (AIV-P1-102): duplicates, other jobs
 * and earlier submissions to this client, and nothing is added until the recruiter confirms. `max` is how many CVs may
 * wait on the list: a CV upload link takes one save only.
 */
export function useAddApplicantsController(jobId: string, services = SERVICES, max = MAX_PICK_CVS) {
  const router = useRouter();
  // The dialog's "CSV / Excel" tab: the sheet is uploaded here, then its own page takes over (mapping and check).
  const [mode, setMode] = useState<'cv' | 'sheet'>('cv');
  const sheet = useSheetImportController(jobId, null, undefined, () => onOpenChange(false));
  // Bumped when the dialog closes: uploads still running stop, and their results are dropped.
  const session = useRef(0);
  const keys = useRef(0);
  const queue = useRef<{ key: string; file: File }[]>([]);
  // The ids of this session's uploads not yet added: deleted if the dialog goes without adding them.
  const unadded = useRef(new Set<string>());
  // Each listed file by its row, so "Try again" can send it again; never stored beyond this dialog session.
  const chosen = useRef(new Map<string, File>());
  const workers = useRef(0);
  const [open, setOpen] = useState(false);
  // No default: the recruiter says where these CVs came from (AIV-P1-165).
  const [source, setSource] = useState<UploadSource | null>(null);
  const [rows, setRows] = useState<CvRow[]>([]);
  const [over, setOver] = useState(0);
  const [leftOut, setLeftOut] = useState<LeftOut[]>([]);
  const [pickErrors, setPickErrors] = useState<PickRefusal[]>([]);
  // How many picks are still being opened.
  const [opening, setOpening] = useState(0);
  // The list as last drawn, for a zip that finishes opening after other changes to it.
  const listed = useRef(rows);
  useEffect(() => {
    listed.current = rows;
  });
  // Ticked once, it stays ticked for this dialog session, every save a batch of its own; reopened, it is unticked.
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<AddApplicantsResult | null>(null);
  // The save threw (a 403, the network): the CVs and source stay chosen (AIV-P2-064).
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  // Saves in flight. Not a transition: it would stay pending through the page's refresh, and hold the dialog open.
  const [pending, setPending] = useState(false);
  // One check at a time; a ref, so starting one is not a render of its own.
  const checking = useRef(false);
  // Bumped when a round ends: a file removed or added during it can leave the same ids waiting, which the effect must see.
  const [round, setRound] = useState(0);
  // A refused or thrown check is not retried by itself; a new pick or reopening tries again.
  const [checkError, setCheckError] = useState<Exclude<CheckCvsResult, { ok: true }>['error'] | null>(null);
  // The saves sent and not yet answered "added", each with its files and idempotency key: a retry sends them as they
  // were, so a second confirm of them adds nobody (AIV-P1-102).
  const attempted = useRef<{ fileIds: string[]; batchId: string }[]>([]);
  // One add, however many saves and retries it takes: its batch ids share a prefix, so it is counted whole.
  // shortcut: after a part-failed add, CVs picked instead of the failed ones in the same open dialog are counted with
  // it in the page's summary line; give them their own add if recruiters read that line as the last pick only.
  const addId = useRef<string | null>(null);

  const ready = rows.flatMap((r) =>
    r.upload.phase === 'done' && !r.added ? [{ key: r.key, fileId: r.upload.fileId }] : [],
  );
  // The rows the next save is about: not yet added (AIV-P1-111's status line).
  const unsaved = rows.filter((r) => !r.added);
  const unchecked = rows.flatMap((r) => (r.upload.phase === 'done' && !r.added && !r.check ? [r.upload.fileId] : []));
  // The round is part of the key, so the ids still waiting when a round ends start the next one.
  const uncheckedKey = unchecked.length ? `${round}:${unchecked.join(',')}` : '';
  // The CVs ready meanwhile wait for the next round, so a pick of 30 is checked in a few calls, not 30.
  useEffect(() => {
    if (checking.current || checkError || !uncheckedKey) return;
    const mine = session.current;
    checking.current = true;
    services
      // One call takes a save's worth; the next round takes the rest, and the list merges duplicates across them.
      .checkCvs({
        jobId,
        fileIds: uncheckedKey.slice(uncheckedKey.indexOf(':') + 1).split(',', MAX_BATCH_ARRIVALS),
      })
      .then((outcome) => {
        if (session.current !== mine) return;
        checking.current = false;
        setRound((n) => n + 1);
        if (!outcome.ok) return setCheckError(outcome.error);
        const byFile = new Map(outcome.checks.map((c) => [c.fileId, c]));
        setRows((list) =>
          list.map((r) => {
            const check = r.upload.phase === 'done' ? byFile.get(r.upload.fileId) : undefined;
            return check ? { ...r, check } : r;
          }),
        );
      })
      .catch((error: unknown) => {
        if (session.current !== mine) return;
        checking.current = false;
        // A thrown check (the network, a 403) is shown and not retried by itself either.
        setCheckError('failed');
        setFailure(saveFailure(error));
      });
  }, [jobId, services, uncheckedKey, checkError]);
  const busy = rows.some(
    (r) => r.upload.phase === 'idle' || r.upload.phase === 'uploading' || r.upload.phase === 'checking',
  );

  // Best effort: a failure leaves an unattached file, as an abandoned tab does.
  // shortcut: a closed tab or a crashed browser sends nothing, so its unadded CVs stay in storage; sweep unattached
  // `cv` files by age in the worker's daily run if pilot storage shows them (AIV-P1-530).
  const discard = (fileIds: string[]) => {
    if (fileIds.length) void services.discardCvs({ jobId, fileIds }).catch(() => undefined);
  };
  /** Ends the dialog session: stops its uploads and deletes what it uploaded and did not add. */
  const end = () => {
    session.current++;
    queue.current = [];
    chosen.current.clear();
    discard([...unadded.current]);
    unadded.current.clear();
  };
  // Leaving the page with the dialog open ("From a sheet", Back) closes it without `onOpenChange`.
  const leave = useRef(end);
  useEffect(() => {
    leave.current = end;
  });
  useEffect(() => () => leave.current(), []);

  /** Uploads each file in turn, a few at a time, for this dialog session only. */
  function enqueue(files: { key: string; file: File }[]) {
    setResult(null);
    setFailure(null);
    setCheckError(null);
    for (const { key, file } of files) chosen.current.set(key, file);
    const mine = session.current;
    const alive = () => session.current === mine;
    const patch = (key: string) => (upload: DirectUpload) => {
      if (alive()) setRows((list) => list.map((r) => (r.key === key ? { ...r, upload } : r)));
    };
    queue.current.push(...files);
    const worker = async () => {
      workers.current++;
      try {
        while (alive()) {
          const next = queue.current.shift();
          if (!next) return;
          const fileId = await services.uploadFile('cv', next.file, patch(next.key), alive);
          // Closed meanwhile: its PUT is over now, so the blob can be deleted.
          if (fileId && !alive()) discard([fileId]);
          else if (fileId) unadded.current.add(fileId);
        }
      } finally {
        workers.current--;
      }
    };
    for (let i = workers.current; i < AT_ONCE; i++) void worker();
  }

  function onOpenChange(next: boolean) {
    // Not while saving: a later save could fail with nobody there to see it (AIV-P2-166).
    if (!next && pending) return;
    setOpen(next);
    if (!next) {
      setMode('cv');
      sheet.onReset();
      end();
      setSource(null);
      setRows([]);
      setOver(0);
      setLeftOut([]);
      setPickErrors([]);
      setOpening(0);
      setConfirmed(false);
      setResult(null);
      setFailure(null);
      checking.current = false;
      setCheckError(null);
      attempted.current = [];
      addId.current = null;
    }
  }

  /** A new pick: what the last one left out or refused goes. */
  function newPick() {
    setOver(0);
    setLeftOut([]);
    setPickErrors([]);
  }

  /** Lists these files after the `current` rows and starts their uploads. */
  function addFiles(files: File[], current: CvRow[]) {
    const { take, over: left } = withinList(files, current, max);
    const picked = take.map((file) => ({ key: String(keys.current++), file }));
    const added: CvRow[] = picked.map(({ key, file }) => ({ key, name: file.name, upload: { phase: 'idle' } }));
    // Also at once, so a second zip opened before the next render counts these.
    listed.current = [...current, ...added];
    setRows((list) => [...list, ...added]);
    setOver((n) => n + left);
    enqueue(picked);
  }

  /** What a zip or folder gave: its CVs on the list, and what was left out under it. */
  function addPicked(picked: Picked, name = '') {
    setLeftOut((before) => [...before, ...picked.leftOut]);
    const { error: why } = picked;
    if (why) setPickErrors((before) => [...before, { name, error: why }]);
    if (picked.cvs.length) addFiles(picked.cvs, listed.current);
  }

  /** Hands over what a zip or folder held once it is read, unless the dialog closed or the page was left meanwhile. */
  function whenRead<T>(reading: Promise<T>, use: (value: T) => void, failed?: () => void) {
    const mine = session.current;
    const settle = (then: () => void) => {
      if (session.current !== mine) return;
      setOpening((n) => n - 1);
      then();
    };
    setOpening((n) => n + 1);
    void reading.then(
      (value) => settle(() => use(value)),
      () => settle(() => failed?.()),
    );
  }

  /** Files picked as they are: CVs go on the list, each zip is opened. */
  function pickFiles(files: File[], current: CvRow[]) {
    const direct = files.filter((file) => !isZip(file.name));
    if (direct.length) addFiles(direct, current);
    for (const zip of files.filter((file) => isZip(file.name)))
      whenRead(openZip(zip), (picked) => addPicked(picked, zip.name));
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
    leftOut,
    pickErrors,
    opening: opening > 0,
    onSelectCvs(files: File[]) {
      newPick();
      pickFiles(files, rows);
    },
    /** A chosen or dropped folder's files with their paths, once read; a rejection means it could not be. */
    onSelectFolder(reading: Promise<{ file: File; path: string }[]>) {
      newPick();
      whenRead(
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
      const file = chosen.current.get(key);
      if (!file) return;
      setRows((list) => list.map((r) => (r.key === key ? { ...r, upload: { phase: 'idle' } } : r)));
      enqueue([{ key, file }]);
    },
    rows,
    over,
    readyCount: ready.length,
    unsavedCount: unsaved.length,
    failedCount: unsaved.filter((r) => r.upload.phase === 'error').length,
    // A failed row goes on Remove (AIV-P1-111), or "Try again" when its upload did not finish (onRetry).
    onRemove(key: string) {
      chosen.current.delete(key);
      // A CV uploaded and not added goes from storage too.
      const row = rows.find((r) => r.key === key);
      if (row?.upload.phase === 'done' && !row.added && unadded.current.delete(row.upload.fileId))
        discard([row.upload.fileId]);
      setRows((list) => list.filter((r) => r.key !== key));
    },
    confirmed,
    onConfirmedChange: setConfirmed,
    check: summariseCheck(rows),
    // A ready CV without its check is being checked, or waits for the round in flight.
    checking: unchecked.length > 0 && !checkError,
    checkError,
    // CVs already clean can be saved while others are still uploading, once the ready ones are checked; each save takes
    // the ready ones.
    canSubmit: ready.length > 0 && unchecked.length === 0 && source !== null && confirmed && !pending,
    pending,
    result,
    failure,
    sheet: {
      accept: sheet.accept,
      upload: sheet.upload,
      error: sheet.error,
      pending: sheet.pending,
      onSelectFile: sheet.onSelectFile,
    } as SheetPick | undefined,
    // After a save, with nothing new waiting, the one primary action is the ranking (AIV-P1-165).
    rankingHref:
      rows.some((r) => r.added) && ready.length === 0 && !busy && !opening ? jobPageHref(jobId, 'candidates') : null,
    onSubmit() {
      if (!source) return;
      // The ready rows by file, in list order.
      const byFile = new Map(
        rows.flatMap((r) => (r.upload.phase === 'done' && !r.added ? [[r.upload.fileId, r] as const] : [])),
      );
      // A save sent before goes again as it was; only files never sent are split anew. Where the list holds one save only
      // (a CV upload link, used once), it is kept only while it is still everything ready, so no second save follows it.
      const oneSave = max <= MAX_BATCH_ARRIVALS;
      attempted.current = attempted.current.filter(
        (save) => save.fileIds.every((id) => byFile.has(id)) && (!oneSave || save.fileIds.length === byFile.size),
      );
      const sent = new Set(attempted.current.flatMap((save) => save.fileIds));
      const add = (addId.current ??= crypto.randomUUID());
      const saves = [
        ...attempted.current,
        ...inSaves(ready.filter((r) => !sent.has(r.fileId))).map((part) => ({
          fileIds: part.map((r) => r.fileId),
          batchId: saveBatchId(add, crypto.randomUUID()),
        })),
      ];
      const mine = session.current;
      // She confirmed them all: leaving the page meanwhile neither stops the later saves nor deletes their files.
      for (const r of ready) unadded.current.delete(r.fileId);
      setPending(true);
      setFailure(null);
      void (async () => {
        const applications: Extract<AddApplicantsResult, { ok: true }>['applications'] = [];
        for (const [i, save] of saves.entries()) {
          const part = save.fileIds.flatMap((id) => byFile.get(id) ?? []);
          if (!attempted.current.includes(save)) attempted.current.push(save);
          let outcome: AddApplicantsResult | null = null;
          let thrown: SaveFailure | null = null;
          try {
            outcome = await services.addApplicants({ jobId, rightToProcessConfirmed: true, source, ...save });
          } catch (error) {
            thrown = saveFailure(error);
          }
          const stillHere = session.current === mine;
          // "Already added" answers a retry of a save that committed and whose answer was lost: it is in.
          if (outcome && !outcome.ok && outcome.error === 'alreadyAdded')
            outcome = { ok: true, applications: alreadyFiled(part) };
          if (!outcome?.ok) {
            // This save and the later ones stay listed for a retry, or go from storage with a page already left.
            const unsent = saves.slice(i).flatMap((later) => later.fileIds);
            if (!stillHere) discard(unsent);
            else {
              for (const fileId of unsent) unadded.current.add(fileId);
              if (thrown) setFailure(thrown);
              else setResult(outcome);
            }
            break;
          }
          attempted.current = attempted.current.filter((other) => other !== save);
          // All in: the next confirm is a new add.
          if (i === saves.length - 1) addId.current = null;
          applications.push(...outcome.applications);
          if (!stillHere) continue;
          // Intake answers in the order the CVs were sent.
          const results = outcome.applications;
          const added = new Map(
            part.map((r, n) => [r.key, results[n]?.created === false ? 'sourceAdded' : 'created'] as const),
          );
          setRows((list) =>
            list.map((r) => {
              const outcomeOf = added.get(r.key);
              return outcomeOf ? { ...r, added: outcomeOf } : r;
            }),
          );
          // The total once, after the last save.
          if (i === saves.length - 1) setResult({ ok: true, applications });
        }
        setPending(false);
        // The job header's Add CVs count, and the ranking, read the new applicants (AIV-P1-101).
        if (applications.length) router.refresh();
      })();
    },
  };
}

export type AddApplicantsController = ReturnType<typeof useAddApplicantsController>;
