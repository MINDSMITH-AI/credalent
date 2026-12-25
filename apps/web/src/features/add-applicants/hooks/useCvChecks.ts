import { MAX_BATCH_ARRIVALS } from '@credalent/intake';
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { saveFailure, type SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { CheckCvsResult, CvRow } from '../domain/addApplicants.ts';
import type { checkCvs } from '../services/addApplicants.ts';

/**
 * Each clean CV is checked before it can be added (AIV-P1-102): duplicates, other jobs and earlier submissions to this
 * client. The CVs ready meanwhile wait for the next round, so a pick of 30 is checked in a few calls, not 30.
 */
export function useCvChecks(
  jobId: string,
  services: { checkCvs: typeof checkCvs },
  rows: CvRow[],
  setRows: Dispatch<SetStateAction<CvRow[]>>,
  session: RefObject<number>,
  onThrown: (failure: SaveFailure) => void,
) {
  // One check at a time; a ref, so starting one is not a render of its own.
  const checking = useRef(false);
  // Bumped when a round ends: a file removed or added during it can leave the same ids waiting, which the effect must see.
  const [round, setRound] = useState(0);
  // A refused or thrown check is not retried by itself; a new pick or reopening tries again.
  const [checkError, setCheckError] = useState<Exclude<CheckCvsResult, { ok: true }>['error'] | null>(null);
  const unchecked = rows.flatMap((r) => (r.upload.phase === 'done' && !r.added && !r.check ? [r.upload.fileId] : []));
  // The round is part of the key, so the ids still waiting when a round ends start the next one.
  const uncheckedKey = unchecked.length ? `${round}:${unchecked.join(',')}` : '';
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
        onThrown(saveFailure(error));
      });
  }, [jobId, services, uncheckedKey, checkError, session, setRows, onThrown]);
  return {
    /** How many ready CVs still wait for their check. */
    unchecked: unchecked.length,
    checkError,
    clearError: () => setCheckError(null),
    reset() {
      checking.current = false;
      setCheckError(null);
    },
  };
}
