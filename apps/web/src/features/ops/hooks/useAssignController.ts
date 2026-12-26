import { useState, useTransition } from 'react';
import type { AssignTarget, AssignView, SupportFailure } from '../domain/support.ts';
import { assignRequest } from '../services/support.ts';

/** The "Assign" dialog: one request, one person from the team, and nothing changes until "Assign" is pressed. */
export function useAssignController(): AssignView & { onOpen(target: AssignTarget): void } {
  const [target, setTarget] = useState<AssignTarget | null>(null);
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState<SupportFailure | null>(null);
  const [pending, start] = useTransition();
  return {
    target,
    assignee,
    error,
    pending,
    onOpen: (next: AssignTarget) => {
      setTarget(next);
      setAssignee(next.assigneeUserId ?? '');
      setError(null);
    },
    onClose: () => setTarget(null),
    onAssigneeChange: setAssignee,
    onConfirm: () =>
      start(async () => {
        if (!target || !assignee) return;
        try {
          const result = await assignRequest({ requestId: target.id, assigneeUserId: assignee });
          if (result.error) setError(result.error);
          else setTarget(null);
        } catch {
          setError('failed');
        }
      }),
  };
}
