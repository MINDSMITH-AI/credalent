import { useState } from 'react';
import { usePending } from '@/features/pending';
import { reasonComplete, type RemovalReason, type RemovalTarget, type RemoveFromJobView } from '../domain/removal.ts';
import * as actions from '../services/removeFromJob.ts';

/**
 * Remove from job (AIV-P1-465): the preview, frozen on the people it opened with; Confirm, the only thing that writes,
 * enabled once a reason is complete; then Undo, and Restore for one already removed. A failed confirm keeps the
 * preview open with "Nothing was changed".
 */
export function useRemoveFromJobController(
  services: Pick<typeof actions, 'removeFromJob' | 'restoreToJob' | 'countOpenRequests'> = actions,
): RemoveFromJobView {
  const [preview, setPreview] = useState<RemoveFromJobView['preview']>(null);
  const [opened, setOpened] = useState(0);
  const [reason, setReason] = useState<RemovalReason | null>(null);
  const [note, setNote] = useState('');
  const [done, setDone] = useState<RemoveFromJobView['done']>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [pending, run] = usePending();

  const restore = (targets: RemovalTarget[]) =>
    run(async () => {
      setRestoreFailed(false);
      // A throw reads as a failed restore, not an unhandled rejection.
      const result = await services
        .restoreToJob({ applicationIds: targets.map((t) => t.applicationId) })
        .catch(() => ({ ok: false }) as const);
      if (!result.ok) return setRestoreFailed(true);
      setDone({ kind: 'restored', restored: targets.filter((t) => result.restored.includes(t.applicationId)) });
      // No router.refresh(): the action's revalidatePath returns the new page, and a refresh beside it would read it twice
      // (AIV-P1-171, AIV-P1-734).
    });

  return {
    preview,
    opened,
    onOpen(targets) {
      setPreview({ targets, openRequests: 0 });
      setOpened((n) => n + 1);
      setReason(null);
      setNote('');
      setDone(null);
      setRestoreFailed(false);
      // The count arrives after the card opens; Confirm closes any open request whether or not it showed.
      void services
        .countOpenRequests(targets.map(({ candidateId, jobId }) => ({ candidateId, jobId })))
        .then((openRequests) => setPreview((p) => (p?.targets === targets ? { targets, openRequests } : p)))
        // A refused count leaves the line out; the confirm itself still closes any open request.
        .catch(() => undefined);
    },
    reason,
    note,
    onReasonChange: setReason,
    onNoteChange: setNote,
    canConfirm: reasonComplete(reason, note),
    async onConfirm() {
      if (!preview || !reason) return;
      const result = await services.removeFromJob({
        applicationIds: preview.targets.map((t) => t.applicationId),
        reason,
        ...(reason === 'other' && { note }),
      });
      // Rejecting shows the card's "Nothing was changed" message and keeps the preview open.
      if (!result.ok) throw new Error(result.error);
      setDone({
        kind: 'removed',
        removed: preview.targets.filter((t) => result.removed.includes(t.applicationId)),
        skipped: result.skipped.map((s) => ({
          name: preview.targets.find((t) => t.applicationId === s.applicationId)?.name ?? null,
          reason: s.reason,
        })),
        total: preview.targets.length,
      });
      setPreview(null);
      // No router.refresh(): the action's revalidatePath returns the new page, and a refresh beside it would read it twice
      // (AIV-P1-171, AIV-P1-734).
    },
    onCancel: () => setPreview(null),
    done,
    onUndo: () => (done?.kind === 'removed' ? restore(done.removed) : Promise.resolve()),
    onRestore: (target) => restore([target]),
    restoreFailed,
    pending,
  };
}
