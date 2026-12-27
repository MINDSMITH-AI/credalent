import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { uploadFile } from '@/features/files';
import type { DirectUpload } from '@/features/files/domain/files.ts';
import type { CvRow } from '../domain/addApplicants.ts';
import type { discardCvs } from '../services/addApplicants.ts';

// A few uploads at a time: each is a handful of server actions plus a status poll every 2 s, and Next.js runs a tab's
// server actions one after another, so 30 at once would queue every other request of the tab behind them. One queue
// serves every pick of the dialog session, so a second pick does not double it.
// shortcut: a slot is held through the malware scan's polling, so with scanning on 30 CVs take about ten scan rounds;
// CVs already clean can be saved meanwhile. Free the slot once the file is stored if pilot uploads prove slow.
const AT_ONCE = 3;

/**
 * One Add CVs dialog session's uploads (AIV-P1-019): each file goes straight to Blob storage through the files module,
 * a few at a time, and what the session uploaded and did not add is deleted when it ends.
 */
export function useCvUploads(
  jobId: string,
  services: { uploadFile: typeof uploadFile; discardCvs: typeof discardCvs },
  setRows: Dispatch<SetStateAction<CvRow[]>>,
) {
  // Bumped when the dialog closes: uploads still running stop, and their results are dropped.
  const session = useRef(0);
  const queue = useRef<{ key: string; file: File }[]>([]);
  // The ids of this session's uploads not yet added: deleted if the dialog goes without adding them.
  const unadded = useRef(new Set<string>());
  // Each listed file by its row, so "Try again" can send it again; never stored beyond this dialog session.
  const chosen = useRef(new Map<string, File>());
  const workers = useRef(0);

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

  return {
    session,
    unadded,
    discard,
    end,
    /** Uploads each file in turn, a few at a time, for this dialog session only. */
    enqueue(files: { key: string; file: File }[]) {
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
            const fileId = await services.uploadFile('cv', next.file, patch(next.key), alive, undefined, jobId);
            // Closed meanwhile: its PUT is over now, so the blob can be deleted.
            if (fileId && !alive()) discard([fileId]);
            else if (fileId) unadded.current.add(fileId);
          }
        } finally {
          workers.current--;
        }
      };
      for (let i = workers.current; i < AT_ONCE; i++) void worker();
    },
    /** The row's file, for "Try again", while this session holds it. */
    chosen: (key: string) => chosen.current.get(key),
    /** A removed row: its file is forgotten, and a CV uploaded and not added goes from storage too. */
    remove(key: string, row: CvRow | undefined) {
      chosen.current.delete(key);
      if (row?.upload.phase === 'done' && !row.added && unadded.current.delete(row.upload.fileId))
        discard([row.upload.fileId]);
    },
  };
}

export type CvUploads = ReturnType<typeof useCvUploads>;
