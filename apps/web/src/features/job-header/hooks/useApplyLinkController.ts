import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useCopyLink } from '@/features/application-links';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { ApplyLinkView } from '../domain/applyLink.ts';
import type { DetailsValues } from '../domain/editDetails.ts';
import * as actions from '../services/editDetails.ts';
import * as hideActions from '../services/hideFromCandidates.ts';

/**
 * The apply-link popover (AIV-P1-669): copies the link, saves the application days through the existing job-details
 * action (audited `job.application_dates_changed`), and flips "Hide from candidates". A failed save keeps what was
 * typed; a refused switch returns to its stored state.
 */
export function useApplyLinkController(
  jobId: string,
  saved: DetailsValues,
  hiddenNow: boolean,
  url: string | null,
  services: Pick<typeof actions, 'editJobDetails'> & Pick<typeof hideActions, 'setHiddenFromCandidates'> = {
    ...actions,
    ...hideActions,
  },
): ApplyLinkView {
  const router = useRouter();
  const { state, copy } = useCopyLink();
  const [days, setDays] = useState({
    applicationsOpenOn: saved.applicationsOpenOn,
    applicationsCloseOn: saved.applicationsCloseOn,
  });
  const [savingDays, setSavingDays] = useState(false);
  const [daysFailed, setDaysFailed] = useState<ApplyLinkView['daysFailed']>(null);
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [hiddenFailed, setHiddenFailed] = useState<ApplyLinkView['hiddenFailed']>(null);
  // A ref, not state: two clicks in one tick both see the state from before.
  const busyDays = useRef(false);
  const busyHide = useRef(false);

  return {
    days,
    onDay: (field, value) => setDays((now) => ({ ...now, [field]: value })),
    savingDays,
    daysFailed,
    async onSaveDays() {
      if (busyDays.current) return;
      busyDays.current = true;
      setSavingDays(true);
      setDaysFailed(null);
      try {
        const result = await services.editJobDetails({ jobId, ...saved, ...days });
        if (!result.ok) return setDaysFailed(result.error === 'daysOrder' ? 'daysOrder' : 'failed');
        router.refresh();
      } catch (error) {
        setDaysFailed(saveFailure(error) === 'saveForbidden' ? 'saveForbidden' : 'failed');
      } finally {
        busyDays.current = false;
        setSavingDays(false);
      }
    },
    // The stored state shows again once the page refreshes with it; until then the person's choice does.
    hidden: hidden ?? hiddenNow,
    hiddenFailed,
    async onHiddenChange(next) {
      if (busyHide.current) return;
      busyHide.current = true;
      setHiddenFailed(null);
      setHidden(next);
      try {
        const result = await services.setHiddenFromCandidates({ jobId, hidden: next });
        if (!result.ok) {
          setHidden(hiddenNow);
          return setHiddenFailed(result.error === 'namesClient' ? 'namesClient' : 'failed');
        }
        router.refresh();
      } catch {
        setHidden(hiddenNow);
        setHiddenFailed('failed');
      } finally {
        busyHide.current = false;
      }
    },
    copied: state && state.ok,
    onCopy: () => (url ? copy('direct', url) : Promise.resolve()),
  };
}
