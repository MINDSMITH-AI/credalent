import { startTransition, useActionState, useState } from 'react';
import {
  initialManageState,
  inTeamFilter,
  TEAM_FILTERS,
  TEAM_PAGE_SIZE,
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
 * invitations' changes: "Send again" is sent at once (it only renews what was already sent); "Take back" is confirmed
 * first. A member is changed on their own page (usePersonController).
 */
export function useMembersController(all: MemberRow[]): MembersView {
  const [state, action, pending] = useActionState(manageMember, initialManageState);
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [page, setPage] = useState(0);
  const [takingBack, setTakingBack] = useState<MemberRow | null>(null);
  // What the line above the list says: the invitation sent again (once its change has succeeded) or taken back.
  const [said, setSaid] = useState<{ what: 'sentAgain' | 'takenBack'; person: string; at: number } | null>(null);
  const shown = inTeamFilter(all, filter);
  const pages = Math.max(1, Math.ceil(shown.length / TEAM_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return {
    state,
    pending,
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
