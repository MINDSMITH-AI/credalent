import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PersonResult, TeamPersonFacts, TeamPersonView } from '../domain/teamPerson.ts';
import { lastDayProblem } from '../domain/teamInvite.ts';
import { changeRoleAction, lastDayAction, pauseAction, removeAction, signOutAction } from '../services/team.ts';

/**
 * One person in the team (AIV-P2-203): the role picked, the open preview (a role change, a pause, a sign-out or the
 * removal with its hand-over) and what the server answered. Nothing is sent until the preview is confirmed; a refusal
 * keeps it open with why nothing changed. The shared preview card ignores a second press while the first is still sent.
 */
export function useTeamPersonController(person: TeamPersonFacts): TeamPersonView {
  const router = useRouter();
  const [role, setRole] = useState(person.role);
  const [dialog, setDialog] = useState<TeamPersonView['dialog']>(null);
  const [receiver, setReceiver] = useState('');
  const [until, setUntil] = useState(person.lastDay !== null);
  const [lastDay, setLastDay] = useState(person.lastDay ?? '');
  // What would be stored: the typed day, or none.
  const chosenDay = until ? lastDay : null;
  const [error, setError] = useState<TeamPersonView['error']>(null);
  const [done, setDone] = useState<TeamPersonView['done']>(null);
  const operatorId = person.id;
  const open = (next: TeamPersonView['dialog']) => {
    setError(null);
    setDialog(next);
  };
  const send = (): Promise<PersonResult> => {
    switch (dialog?.kind) {
      case 'role':
        return changeRoleAction({ operatorId, role: dialog.role });
      case 'pause':
        return pauseAction({ operatorId, paused: !person.paused });
      case 'signOut':
        return signOutAction({ operatorId });
      case 'lastDay':
        return lastDayAction({ operatorId, lastDay: chosenDay });
      case 'remove':
        return removeAction({ operatorId, toUserId: person.held.length > 0 ? receiver || null : null });
      default:
        return Promise.resolve({ ok: false, error: 'failed' });
    }
  };
  return {
    person,
    role,
    onRole: (next) => {
      setRole(next);
      setDone(null);
    },
    dialog,
    onOpen: open,
    onClose: () => open(null),
    until,
    onUntil: setUntil,
    lastDay,
    onLastDay: setLastDay,
    lastDayReady:
      chosenDay !== person.lastDay && (chosenDay === null || lastDayProblem(chosenDay, person.now) === null),
    receiver,
    onReceiver: setReceiver,
    onConfirm: async () => {
      setError(null);
      const result = await send();
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      const removed = dialog?.kind === 'remove' && !result.waiting;
      setDone(result.waiting ? 'waiting' : dialog?.kind === 'signOut' ? 'signed_out' : 'saved');
      setDialog(null);
      // The person is gone: back to the list, which the action has already made fresh.
      if (removed) router.push('/ops/team');
      return true;
    },
    error,
    done,
  };
}
