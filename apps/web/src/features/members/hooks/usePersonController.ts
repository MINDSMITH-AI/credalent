import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ADD_ROLES, initialManageState, type ManageState } from '../domain/members.ts';
import { choicesChanged, type PersonDialog, type PersonFacts, type PersonView } from '../domain/person.ts';
import { manageMember } from '../services/memberActions.ts';
import { pausePerson, removeFromTeam, setJobChoices, signOutPerson } from '../services/personActions.ts';

type Answer = { error: PersonView['error']; left?: PersonView['left'] };

const DONE = { signOut: 'signedOut', pause: 'paused', resume: 'resumed' } as const;

const managed = (state: ManageState): Answer => ({ error: state.feature ? 'limit' : state.error });

/**
 * One person's page (AIV-P2-212, AIV-P2-213): the role picked, the open preview (a role change, their jobs, a
 * pause, a sign-out or the removal with its hand-over) and what the server answered. Nothing is sent until the preview is confirmed; a
 * refusal keeps it open with why nothing changed. The shared preview card ignores a second press while the first is sent.
 */
export function usePersonController(person: PersonFacts): PersonView {
  const router = useRouter();
  const [role, setRole] = useState(ADD_ROLES.find((each) => each === person.role) ?? null);
  const [picked, setPicked] = useState<PersonView['picked']>({});
  const [dialog, setDialog] = useState<PersonDialog | null>(null);
  const [receivers, setReceivers] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState<Answer>({ error: null });
  const [done, setDone] = useState<PersonView['done']>(null);
  const open = (next: PersonDialog | null) => {
    setAnswer({ error: null });
    setDone(null);
    setDialog(next);
  };
  const send = async (): Promise<Answer> => {
    switch (dialog?.kind) {
      case 'role': {
        const form = new FormData();
        form.set('intent', 'role');
        form.set('userId', person.id);
        form.set('role', role ?? '');
        return managed(await manageMember(initialManageState, form));
      }
      case 'jobs':
        return managed(await manageMember(initialManageState, dialog.form));
      case 'choices': {
        const choices = choicesChanged(person.inGroups?.rows ?? [], picked).map(({ id, choice }) => ({
          jobId: id,
          choice,
        }));
        return { error: (await setJobChoices({ userId: person.id, choices })).ok ? null : 'failed' };
      }
      case 'signOut':
        return { error: (await signOutPerson({ userId: person.id })).ok ? null : 'failed' };
      case 'pause':
      case 'resume': {
        const result = await pausePerson({ userId: person.id, intent: dialog.kind });
        return { error: result.ok ? null : result.error };
      }
      default: {
        const give = person.work.flatMap(({ key, kind, items }) => {
          const to = receivers[key];
          return to ? items.map(({ id }) => ({ kind, id, to })) : [];
        });
        const result = await removeFromTeam({ userId: person.id, give });
        return result.ok ? { error: null } : result;
      }
    }
  };
  return {
    person,
    role,
    onRole: (next) => {
      setRole(next);
      setDone(null);
    },
    picked,
    onPick: (jobId, choice) => {
      setPicked((before) => ({ ...before, [jobId]: choice }));
      setDone(null);
    },
    dialog,
    onOpen: open,
    onClose: () => open(null),
    receivers,
    onReceiver: (group, userId) => setReceivers((chosen) => ({ ...chosen, [group]: userId })),
    async onConfirm() {
      setAnswer({ error: null });
      const next = await send();
      if (next.error) {
        setAnswer(next);
        // Something changed since the page was read: the page and its choices are read again from what is stored now.
        if (next.error === 'left' || next.error === 'receiver' || next.error === 'changed') {
          setReceivers({});
          router.refresh();
        }
        return false;
      }
      // The person is gone: back to the list, which the action has made fresh.
      if (dialog?.kind === 'remove') router.push('/app/settings/members');
      setDone(dialog && dialog.kind in DONE ? DONE[dialog.kind as keyof typeof DONE] : 'saved');
      setDialog(null);
      return true;
    },
    error: answer.error,
    left: answer.left ?? [],
    done,
  };
}
