import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { canDecline, type RoleRequestActionsView } from '../domain/roleRequests.ts';
import { declineRoleRequest, markRoleRequestHandled } from '../services/roleRequests.ts';

/**
 * "Mark handled" and "Decline" for one open role request (AIV-P5-016). Declining goes through the preview card with its
 * note; a refusal says so and changes nothing. `onDone` runs before the list reloads without the request.
 */
export function useRoleRequestActionsController(
  id: string,
  onDone: (status: 'handled' | 'declined') => void,
): RoleRequestActionsView {
  const router = useRouter();
  const [handling, run] = usePending();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return {
    handling,
    failed,
    onHandle: () =>
      void run(async () => {
        setFailed(false);
        try {
          await markRoleRequestHandled({ id });
        } catch {
          setFailed(true);
          return;
        }
        onDone('handled');
        router.refresh();
      }),
    declineOpen: open,
    onDeclineOpenChange: (next) => {
      setOpen(next);
      if (next) setNote('');
    },
    note,
    onNoteChange: setNote,
    canDecline: canDecline(note),
    onDecline: async () => {
      await declineRoleRequest({ id, note });
      setOpen(false);
      onDone('declined');
      router.refresh();
    },
  };
}
