import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { usePolling } from '@/features/polling';
import {
  PAGE_SIZE,
  visibleRows,
  type AddPreviewState,
  type MatchData,
  type MatchesView,
  type Shown,
} from '../domain/matches.ts';
import * as addActions from '../services/addToJob.ts';
import * as startActions from '../services/startMatch.ts';

const POLL_MS = 5000;

export type MatchServices = Pick<typeof addActions, 'previewAddToJob' | 'addToJob'> &
  Pick<typeof startActions, 'startMatch'>;
const services: MatchServices = { ...addActions, ...startActions };

/**
 * "Add from your candidates" (AIV-P2-153): starts the check when people are waiting and nothing is running, re-reads
 * while it runs, and holds the two "show" switches, the page, the selection and the "Add to job" preview
 * (AIV-P2-156). Only the preview's Confirm adds anyone.
 */
export function useMatchesController(data: MatchData, deps: MatchServices = services): MatchesView {
  const router = useRouter();
  const [shown, setShown] = useState<Shown>({ notAdvanced: false, inInterview: false });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [startFailed, setStartFailed] = useState(false);
  const [preview, setPreview] = useState<AddPreviewState | null>(null);
  const [done, setDone] = useState<{ added: number; notAdded: number } | null>(null);
  const started = useRef(false);
  const active = data.run?.active === true;
  const due = data.open && !active && data.waiting + data.budgetUsedUp > 0;

  const start = async () => {
    setStartFailed(false);
    const { ok } = await deps.startMatch(data.jobId);
    if (ok) router.refresh();
    else setStartFailed(true);
  };
  // Once per visit, and never into a spent budget: that one is the person's "Check the rest".
  // After a spent budget everyone left is `budgetUsedUp`, not `waiting`.
  const auto = due && data.waiting > 0;
  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    void start();
  });
  usePolling(active, () => router.refresh(), POLL_MS);

  const rows = visibleRows(data.rows, shown);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  // Only people the team uploaded, still listed, can be ticked.
  const addable = new Set(rows.filter((r) => !r.applied && data.open).map((r) => r.personId));
  const selectedIds = selected.filter((id) => addable.has(id));

  const openAdd = async (personIds: readonly string[]) => {
    const batchId = crypto.randomUUID();
    const next = { personIds, people: null, notAddable: 0, batchId, confirmed: false, failed: false };
    setDone(null);
    setPreview(next);
    const result = await deps.previewAddToJob({ jobId: data.jobId, personIds: [...personIds] });
    setPreview((current) =>
      // Cancelled or replaced while it was read: nothing to show.
      current?.batchId !== batchId
        ? current
        : result.ok
          ? {
              ...current,
              people: result.addable.map((p) => ({ personId: p.personId, name: p.displayName })),
              notAddable: result.refused.length,
            }
          : { ...current, failed: true },
    );
  };

  return {
    rows: rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE),
    total: rows.length,
    page: at,
    pages,
    onPage: setPage,
    shown,
    onShown(next: Shown) {
      setShown(next);
      setPage(0);
    },
    selectedIds,
    onSelectedIdsChange: setSelected,
    canCheckRest: due,
    onCheckRest: start,
    startFailed,
    preview,
    done,
    onAdd: openAdd,
    onCancelAdd: () => setPreview(null),
    onConfirmedChange: (confirmed: boolean) => setPreview((c) => c && { ...c, confirmed }),
    async onConfirmAdd(): Promise<false | undefined> {
      if (!preview?.people || !preview.confirmed) return false;
      const result = await deps.addToJob({
        jobId: data.jobId,
        personIds: preview.people.map((p) => p.personId),
        rightToProcessConfirmed: true,
        batchId: preview.batchId,
      });
      if (!result.ok && result.error !== 'alreadyAdded') {
        setPreview({ ...preview, failed: true });
        // Rejecting keeps the card open with "Nothing changed".
        throw new Error(result.error);
      }
      setPreview(null);
      setSelected([]);
      setDone(result.ok ? { added: result.added, notAdded: result.notAdded } : null);
      // A save revalidates the page itself (AIV-P1-734); "already added" answers without one, so read it here.
      if (!result.ok) router.refresh();
      return undefined;
    },
  };
}
