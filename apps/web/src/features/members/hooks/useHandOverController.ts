import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { HandOverCard, HandOverInput } from '../domain/members.ts';
import { handOverWorkspace } from '../services/memberActions.ts';

/**
 * "Hand over the workspace" (AIV-P2-206): the admin the owner picks, and each step sent to the server, which is the
 * control. The action reads the page again, so the card shows the new step; a refused step says nothing was changed.
 */
export function useHandOverController(card: HandOverCard, send = handOverWorkspace) {
  const [choosing, setChoosing] = useState(false);
  const [selected, setSelected] = useState('');
  // Derived on every render: the page reads the admins again without remounting this, so a stored choice goes stale.
  const chosen = card.admins.find((admin) => admin.value === selected) ?? card.admins[0];
  const [failed, setFailed] = useState(false);
  const [pending, run] = usePending();
  return {
    card,
    choosing,
    onChoosing: setChoosing,
    selected: chosen?.value ?? '',
    onSelect: setSelected,
    pending,
    failed,
    onSend: (input: HandOverInput) =>
      void run(async () => {
        const { ok } = await send(input);
        setFailed(!ok);
        if (ok) setChoosing(false);
      }),
  };
}
