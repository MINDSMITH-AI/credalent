import { useState } from 'react';
import { panelChangeSchema, type InterviewRow, type PanelError, type PanelView } from '../domain/interviews.ts';
import type { InterviewerOption } from '../domain/schedule.ts';
import { changePanel } from '../services/changePanel.ts';

/**
 * "Add interviewer" and "Not taking part" on the Interviews list (AIV-P1-281): the person (to add), the reason, and
 * Confirm, the only thing that writes. A refused confirm keeps what was entered.
 */
export function usePanelController(interviewers: InterviewerOption[] = [], services = { changePanel }): PanelView {
  const [row, setRow] = useState<InterviewRow | null>(null);
  const [mode, setMode] = useState<'add' | 'withdraw'>('add');
  const [interviewerUserId, setInterviewer] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<PanelError | null>(null);
  const input = row && {
    interviewId: row.id,
    // A guest who has not accepted yet is added by their invitation (AIV-P1-486).
    ...(mode === 'add' &&
      (interviewers.some((o) => o.pending && o.value === interviewerUserId)
        ? { invitationId: interviewerUserId }
        : { interviewerUserId })),
    reason,
  };
  return {
    row,
    mode,
    onOpen(opened, next) {
      setRow(opened);
      setMode(next);
      setInterviewer('');
      setReason('');
      setError(null);
    },
    onClose: () => setRow(null),
    interviewerUserId,
    onInterviewerChange: setInterviewer,
    reason,
    onReasonChange: setReason,
    canConfirm: !!input && panelChangeSchema.safeParse(input).success && (mode === 'withdraw' || !!interviewerUserId),
    error,
    async onConfirm() {
      if (!input) return;
      const result = await services.changePanel(input);
      if (!result.ok) {
        setError(result.error);
        throw new Error(result.error);
      }
      setRow(null);
    },
  };
}
