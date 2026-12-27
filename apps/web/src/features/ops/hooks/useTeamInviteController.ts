import type { OperatorRole } from '@credalent/ops';
import { useState } from 'react';
import {
  addressProblems,
  lastDayProblem,
  MAX_INVITED,
  parseAddresses,
  type TeamInviteView,
} from '../domain/teamInvite.ts';
import { copyLink } from '../services/copyLink.ts';
import { inviteOperatorsAction } from '../services/team.ts';

/**
 * "Add people to your team" (AIV-P2-202): the typed addresses, the role and the optional last day, the preview of who
 * gets which role, and what sending answered. Nothing is sent until the preview is confirmed; the server validates
 * everything again. The shared preview card ignores a second press while the first is still sent.
 */
export function useTeamInviteController(onTeam: readonly string[], now: Date): TeamInviteView {
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<OperatorRole>('sales');
  const [until, setUntil] = useState(false);
  const [lastDay, setLastDay] = useState('');
  const [checked, setChecked] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<TeamInviteView['error']>(null);
  const [result, setResult] = useState<TeamInviteView['result']>(null);

  const typed = parseAddresses(emails);
  const problems = addressProblems(typed, new Set(onTeam));
  const addresses = [...new Set(typed)];
  // An Owner has no last day (ADR-029 point 3): the choice is not offered, and none is sent.
  const ends = until && role !== 'owner';
  const dayProblem = ends ? lastDayProblem(lastDay, now) : null;
  const canSend =
    addresses.length > 0 && addresses.length <= MAX_INVITED && problems.length === 0 && dayProblem === null;
  return {
    emails,
    onEmails: (value) => {
      setEmails(value);
      setError(null);
    },
    role,
    onRole: setRole,
    until: ends,
    onUntil: setUntil,
    lastDay,
    onLastDay: setLastDay,
    addresses,
    problems: checked ? problems : [],
    lastDayProblem: checked ? dayProblem : null,
    onBlur: () => setChecked(true),
    asks: role === 'owner',
    canSend,
    previewOpen,
    onPreview: () => {
      setChecked(true);
      setError(null);
      if (canSend) setPreviewOpen(true);
    },
    onClosePreview: () => setPreviewOpen(false),
    onConfirm: async () => {
      setError(null);
      const sent = await inviteOperatorsAction({ emails: addresses, role, lastDay: ends ? lastDay : null });
      if (!sent.ok) {
        setError(sent.error);
        return false;
      }
      setResult(sent);
      setPreviewOpen(false);
      return true;
    },
    error,
    result,
    onAddMore: () => {
      setResult(null);
      setEmails('');
      setChecked(false);
    },
    onCopy: (link) => void copyLink(link),
  };
}
