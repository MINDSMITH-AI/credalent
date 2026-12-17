import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { RubricView, SkillUpgradeView } from '../domain/rubric.ts';
import { upgradeSkills } from '../services/upgradeSkills.ts';

/**
 * "Upgrade to version N" (AIV-P1-560): opens the preview of what changes for the rubric's skills; nothing changes until
 * Confirm, which needs a reason. The result is a new draft version that needs its own approval.
 */
export function useSkillUpgradeController(jobId: string, preview: RubricView['upgrade']): SkillUpgradeView | null {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<SkillUpgradeView['status']>('idle');
  if (!preview) return null;
  return {
    preview,
    open,
    reason,
    pending,
    status,
    onOpenChange: (next) => {
      setOpen(next);
      if (next) setStatus('idle');
    },
    onReason: setReason,
    onConfirm: async () => {
      setPending(true);
      let result;
      try {
        result = await upgradeSkills({ jobId, toVersion: preview.toVersion, reason });
      } catch (error) {
        // A refused or dropped call keeps the preview open with the reason typed.
        setStatus(saveFailure(error));
        throw error;
      } finally {
        setPending(false);
      }
      if ('error' in result) {
        setStatus(result.error);
        throw new Error(result.error);
      }
      setStatus('upgraded');
      setOpen(false);
      setReason('');
      router.refresh();
    },
  };
}
