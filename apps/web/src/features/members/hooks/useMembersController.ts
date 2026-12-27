import { startTransition, useActionState, useState } from 'react';
import {
  initialManageState,
  inTeamFilter,
  TEAM_FILTERS,
  TEAM_PAGE_SIZE,
  type MemberDialog,
  type MemberRow,
  type MembersView,
  type TeamFilter,
} from '../domain/members.ts';
import { manageMember } from '../services/memberActions.ts';

const invitationForm = (intent: 'reissue' | 'revoke', invitationId: string) => {
  const data = new FormData();
  data.set('intent', intent);
  data.set('invitationId', invitationId);
  return data;
};

/**
 * The team list (AIV-P2-208): the filter and the page, both in the browser (the rows came with the page), and its
 * changes. A member's role, jobs and removal are one posted action and its last result, with the one dialog open; a
 * dialog closes once its own change succeeds, and a refused change keeps it open with the error. An invitation's "Send
 * again" is sent at once (it only renews what was already sent); "Take back" is confirmed first.
 */
export function useMembersController(all: MemberRow[]): MembersView {
  const [state, action, pending] = useActionState(manageMember, initialManageState);
  const [dialog, setDialog] = useState<(MemberDialog & { at: number }) | null>(null);
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [page, setPage] = useState(0);
  const [takingBack, setTakingBack] = useState<MemberRow | null>(null);
  // What the line above the list says: the invitation sent again (once its change has succeeded) or taken back.
  const [said, setSaid] = useState<{ what: 'sentAgain' | 'takenBack'; person: string; at: number } | null>(null);
  const open = dialog?.at === state.done ? dialog : null;
  const shown = inTeamFilter(all, filter);
  const pages = Math.max(1, Math.ceil(shown.length / TEAM_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return {
    state,
    action,
    pending,
    dialog: open && { kind: open.kind, id: open.id },
    onOpenDialog: (next) => setDialog({ ...next, at: state.done }),
    onCloseDialog: () => setDialog(null),
    filter,
    counts: Object.fromEntries(
      TEAM_FILTERS.map((each) => [each, inTeamFilter(all, each).length]),
    ) as MembersView['counts'],
    onFilter: (next) => {
      setFilter(next);
      setPage(0);
    },
    rows: shown.slice(current * TEAM_PAGE_SIZE, (current + 1) * TEAM_PAGE_SIZE),
    total: shown.length,
    page: current,
    pages,
    onPage: setPage,
    onSendAgain: (row) => {
      setSaid({ what: 'sentAgain', person: row.label, at: state.done + 1 });
      startTransition(() => action(invitationForm('reissue', row.id)));
    },
    takingBack,
    onTakeBack: setTakingBack,
    onConfirmTakeBack: async () => {
      if (!takingBack) return false;
      const result = await manageMember(initialManageState, invitationForm('revoke', takingBack.id));
      if (result.error !== null) throw new Error('not taken back');
      setSaid({ what: 'takenBack', person: takingBack.label, at: state.done });
      setTakingBack(null);
      return true;
    },
    // A refused "Send again" never reaches its count; where email is off the link to copy says it instead.
    said: said && said.at === state.done && !(said.what === 'sentAgain' && state.link) ? said : null,
  };
}
