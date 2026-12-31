import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { closeJobSchema, type CloseJobView } from '../domain/closeJob.ts';
import { closeJob } from '../services/closeJob.ts';
import { loadUndecided } from '../services/undecided.ts';

/**
 * "Close job" or "Reopen job" in the job header (AIV-P1-206): the required reason, then Confirm, the only thing that
 * writes. A confirm with no reason says so and writes nothing; a failed save keeps the reason so it can be tried again.
 * Until the person edits it, the reason is the current `defaultReason` (AIV-P1-290); cleared, it starts from the default
 * again when the dialog reopens. Reopening also asks for the day applications close (AIV-P1-725), starting from `closeDay`;
 * a refused day says why beside the field and changes nothing.
 */
export function useCloseJobController(
  jobId: string,
  reopen: boolean,
  defaultReason = '',
  closeDay = '',
  services = { closeJob, loadUndecided },
): CloseJobView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Null until the person edits it: the field then reads the current default (AIV-P1-290).
  const [typed, setTyped] = useState<string | null>(null);
  const reason = typed ?? defaultReason;
  const [reasonError, setReasonError] = useState(false);
  const [atLimit, setAtLimit] = useState(false);
  const [closeOn, setCloseOn] = useState(closeDay);
  const [undecided, setUndecided] = useState<CloseJobView['undecided']>('loading');
  const [dayError, setDayError] = useState<CloseJobView['dayError']>(null);

  return {
    open,
    onOpenChange(next) {
      setOpen(next);
      setReasonError(false);
      setAtLimit(false);
      setDayError(null);
      if (next) setCloseOn(closeDay);
      if (next && !reopen) {
        // Read at each opening, so the count is the one she closes on.
        setUndecided('loading');
        void services.loadUndecided(jobId).then(
          (read) => setUndecided(read ?? 'failed'),
          () => setUndecided('failed'),
        );
      }
      if (next && !typed?.trim()) setTyped(null);
    },
    undecided,
    reason,
    onReasonChange: setTyped,
    // Gone as soon as a reason is typed (AIV-P1-775).
    reasonError: reasonError && !reason.trim(),
    closeOn,
    onCloseOnChange: (day) => {
      setCloseOn(day);
      setDayError(null);
    },
    dayError,
    atLimit,
    async onConfirm() {
      if (!closeJobSchema.shape.reason.safeParse(reason).success) {
        setReasonError(true);
        return false;
      }
      setDayError(null);
      const result = await services.closeJob({
        jobId,
        reopen,
        reason,
        ...(reopen && { applicationsCloseOn: closeOn }),
      });
      // Rejecting shows the card's "nothing was changed" message and keeps the dialog open.
      if (!result.ok) {
        if (result.error === 'dayPast' || result.error === 'daysOrder') {
          setDayError(result.error);
          return false;
        }
        setAtLimit('feature' in result);
        throw new Error(result.error);
      }
      setOpen(false);
      setTyped(null);
      router.refresh();
      return true;
    },
  };
}
