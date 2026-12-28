import { useState } from 'react';
import { usePending } from '@/features/pending/index.ts';
import { reasonReady, type CompanyOwnerCard, type OwnerCardView } from '../domain/company.ts';
import { askOwnerChangeAction } from '../services/company.ts';

/**
 * The "Change the owner" card of a company's people page (AIV-P2-205): the admin chosen and the reason. Pressing the
 * button only asks a second person; the server is the control, and its refusal is shown as its word.
 */
export function useCompanyOwnerController(
  workspaceId: string,
  card: CompanyOwnerCard,
  ask = askOwnerChangeAction,
): OwnerCardView {
  const [picked, setPicked] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<OwnerCardView['error']>(null);
  const [asked, setAsked] = useState(false);
  const [pending, run] = usePending();
  // Derived on every render: the page reads the admins again without remounting this, so a stored choice goes stale.
  const toUserId = (card.admins.find((admin) => admin.id === picked) ?? card.admins[0])?.id ?? '';
  return {
    card,
    toUserId,
    onChoose: setPicked,
    reason,
    onReason: setReason,
    pending,
    onAsk: () =>
      void run(async () => {
        if (!reasonReady(reason)) return setError('reason_required');
        const result = await ask({ workspaceId, toUserId, reason }).catch(
          () => ({ ok: false, error: 'failed' }) as const,
        );
        setError(result.ok ? null : result.error);
        if (!result.ok) return;
        setAsked(true);
        setReason('');
      }),
    error,
    asked,
  };
}
