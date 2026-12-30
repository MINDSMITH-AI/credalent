import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  canExtend,
  extendedTrialEnd,
  TRIAL_EXTENSIONS,
  type ExtendTrialView,
  type TrialExtension,
} from '../domain/account.ts';
import { reasonReady } from '../domain/workspaces.ts';
import { extendTrialOfWorkspace } from '../services/account.ts';

export type CurrentTrial = {
  workspaceId: string;
  name: string;
  endsOn: string;
  extendedDays: number;
  /** The server's Gulf day, so the preview and the server start from the same one. */
  today: string;
};

/** "Extend trial" (AIV-P5-057): 7 or 14 days, the new end day shown, then the confirm with a reason. */
export function useExtendTrialController(trial: CurrentTrial): ExtendTrialView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<TrialExtension>(TRIAL_EXTENSIONS[0]);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const newEndsOn = canExtend(trial.extendedDays, days)
    ? extendedTrialEnd(trial.endsOn, days, new Date(`${trial.today}T00:00:00Z`))
    : null;
  return {
    name: trial.name,
    endsOn: trial.endsOn,
    newEndsOn,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (!next) return;
      setDays(TRIAL_EXTENSIONS[0]);
      setReason('');
      setDone(false);
    },
    days,
    onDaysChange: setDays,
    reason,
    onReasonChange: setReason,
    canConfirm: newEndsOn !== null && reasonReady(reason),
    onConfirm: async () => {
      await extendTrialOfWorkspace({ workspaceId: trial.workspaceId, days, expectedEndsOn: trial.endsOn, reason });
      setOpen(false);
      setDone(true);
      router.refresh();
    },
    done,
  };
}
