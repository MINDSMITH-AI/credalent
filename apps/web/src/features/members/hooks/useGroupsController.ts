import { useState } from 'react';
import {
  changesNothing,
  changesOf,
  effectOf,
  mayLead,
  type GroupDraft,
  type GroupError,
  type GroupsData,
  type GroupsView,
} from '../domain/groups.ts';
import { addToGroup, changeGroup, deleteGroup, makeGroup } from '../services/groupActions.ts';

const EMPTY: GroupDraft = { name: '', leaderId: '', people: [], targets: [] };

/**
 * The groups page (AIV-P2-216): the open form (a new group, one being edited, or "Add someone"), its preview with who
 * will see what, and what the server answered. Nothing is sent until the preview is confirmed; the actions check
 * everything again. The shared preview card ignores a second press while the first is sent.
 */
export function useGroupsController(data: GroupsData): GroupsView {
  // The group as it was when its form opened: what a colleague changes meanwhile is no change of this form's.
  const [panel, setPanel] = useState<GroupsView['panel']>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [picked, setPicked] = useState('');
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<GroupsView['preview']>(null);
  const [error, setError] = useState<GroupError | null>(null);
  const [done, setDone] = useState(false);

  const group = panel && panel.kind !== 'new' ? panel.group : undefined;
  const changes = panel?.kind === 'edit' ? changesOf(panel.group, draft) : null;
  const missing = { name: draft.name.trim() === '', leader: draft.leaderId === '' };

  const effect = (userId: string, joins: boolean) => {
    const person = data.people.find((p) => p.value === userId);
    // Someone paused is not among the people to add, and still leaves with a deleted group.
    const named = person ?? group?.people.find((p) => p.value === userId);
    return { person: named?.label ?? '', effect: person ? effectOf(person, joins) : ('ownAccess' as const) };
  };
  const inGroup = (userId: string) => group?.people.some((p) => p.value === userId) ?? false;
  const joining = panel?.kind === 'add' ? [picked] : draft.leaderId && !inGroup(draft.leaderId) ? [draft.leaderId] : [];
  const leaving = changes?.removePeople ?? [];
  const labels = (values: string[]) =>
    [...data.free, ...(group?.targets ?? [])].filter((o) => values.includes(o.value)).map((o) => o.label);

  const onPanel: GroupsView['onPanel'] = (next) => {
    const opened = next && next.kind !== 'new' ? data.groups.find((g) => g.id === next.groupId) : undefined;
    setPanel(!next || next.kind === 'new' ? next : opened ? { kind: next.kind, group: opened } : null);
    const leader = data.people.find((p) => p.value === opened?.leader?.value);
    setDraft(
      opened
        ? {
            name: opened.name,
            // A leader whose role no longer leads, or who is paused, is chosen anew.
            leaderId: leader && mayLead(leader) ? leader.value : '',
            people: opened.people.map((p) => p.value),
            targets: opened.targets.map((target) => target.value),
          }
        : EMPTY,
    );
    setPicked('');
    setTried(false);
    setError(null);
    setDone(false);
  };

  return {
    ...data,
    panel,
    onPanel,
    draft,
    onDraft: (change) => setDraft((before) => ({ ...before, ...change })),
    picked,
    onPicked: setPicked,
    missing: tried && panel?.kind !== 'add' ? missing : { name: false, leader: false },
    preview,
    onPreview: (next) => {
      setError(null);
      if (next === 'save') {
        setTried(true);
        if (panel?.kind === 'add' ? !picked : missing.name || missing.leader) return;
        // Nothing to save: the form closes, as Cancel does.
        if (changes && changesNothing(changes)) return onPanel(null);
      }
      setPreview(next);
    },
    effects:
      preview === 'delete'
        ? // Everyone in it now, whoever joined since the form opened too: deleting it changes what they see.
          (data.groups.find((g) => g.id === group?.id)?.people ?? []).map((p) => effect(p.value, false))
        : [...joining.map((id) => effect(id, true)), ...leaving.map((id) => effect(id, false))],
    added: panel?.kind === 'new' ? labels(draft.targets) : labels(changes?.addTargets ?? []),
    removed: labels(changes?.removeTargets ?? []),
    onConfirm: async () => {
      setError(null);
      const { leaderId, name, targets } = draft;
      const result = await (panel?.kind === 'new'
        ? makeGroup({ name: name.trim(), leaderId, targets })
        : !group
          ? ({ ok: false, error: 'changed' } as const)
          : preview === 'delete'
            ? deleteGroup({ groupId: group.id })
            : changes
              ? changeGroup(changes)
              : addToGroup({ groupId: group.id, userId: picked }));
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      setPreview(null);
      onPanel(null);
      setDone(true);
      return true;
    },
    error,
    done,
  };
}
