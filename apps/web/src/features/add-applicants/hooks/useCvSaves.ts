import { MAX_BATCH_ARRIVALS, saveBatchId } from '@credalent/intake';
import { useRouter } from 'next/navigation';
import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { saveFailure, type SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  alreadyFiled,
  inSaves,
  type AddApplicantsResult,
  type CvRow,
  type UploadSource,
} from '../domain/addApplicants.ts';
import type { addApplicants } from '../services/addApplicants.ts';
import type { CvUploads } from './useCvUploads.ts';

/**
 * Files the clean CVs with the chosen source in saves of up to 200 (AIV-P1-019, AIV-P1-102). A save that failed goes
 * again as it was, so a second confirm of it adds nobody. `max` is how many CVs may wait on the list.
 */
export function useCvSaves(
  jobId: string,
  services: { addApplicants: typeof addApplicants },
  max: number,
  { session, unadded, discard }: Pick<CvUploads, 'session' | 'unadded' | 'discard'>,
  setRows: Dispatch<SetStateAction<CvRow[]>>,
) {
  const router = useRouter();
  const [result, setResult] = useState<AddApplicantsResult | null>(null);
  // The save threw (a 403, the network): the CVs and source stay chosen (AIV-P2-064).
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  // Saves in flight. Not a transition: it would stay pending through the page's refresh, and hold the dialog open.
  const [pending, setPending] = useState(false);
  // The saves sent and not yet answered "added", each with its files and idempotency key: a retry sends them as they
  // were, so a second confirm of them adds nobody (AIV-P1-102).
  const attempted = useRef<{ fileIds: string[]; batchId: string }[]>([]);
  // One add, however many saves and retries it takes: its batch ids share a prefix, so it is counted whole.
  // shortcut: after a part-failed add, CVs picked instead of the failed ones in the same open dialog are counted with
  // it in the page's summary line; give them their own add if recruiters read that line as the last pick only.
  const addId = useRef<string | null>(null);
  const clear = () => {
    setResult(null);
    setFailure(null);
  };
  return {
    result,
    failure,
    pending,
    onThrown: setFailure,
    clear,
    reset() {
      clear();
      attempted.current = [];
      addId.current = null;
    },
    submit(rows: CvRow[], source: UploadSource) {
      const ready = rows.flatMap((r) =>
        r.upload.phase === 'done' && !r.added ? [{ key: r.key, fileId: r.upload.fileId }] : [],
      );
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
            const matched = part.flatMap(({ check }) =>
              check?.byEmail ? [{ fileId: check.fileId, personId: check.key }] : [],
            );
            outcome = await services.addApplicants({
              jobId,
              rightToProcessConfirmed: true,
              source,
              ...(matched.length > 0 && { matched }),
              ...save,
            });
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
