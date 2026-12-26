import { useState } from 'react';
import { usePending } from '@/features/pending/index.ts';
import {
  inTeamFilter,
  TEAM_FILTERS,
  TEAM_PAGE_SIZE,
  type TeamFilter,
  type TeamRow,
  type TeamView,
} from '../domain/team.ts';
import { copyLink } from '../services/copyLink.ts';
import { resendInvitationAction, takeBackInvitationAction } from '../services/team.ts';

/**
 * The team list (AIV-P2-201): the filter and the page, both in the browser; the rows came with the page. An invitation's
 * "Send again" is sent at once (it only renews what was already sent); "Take back" is confirmed first (AIV-P2-202).
 */
export function useOperatorTeamController(all: TeamRow[], now: Date, emails: boolean): TeamView {
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [page, setPage] = useState(0);
  const [takingBack, setTakingBack] = useState<TeamRow | null>(null);
  const [done, setDone] = useState<TeamView['done']>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [, run] = usePending();
  const shown = inTeamFilter(all, filter);
  const pages = Math.max(1, Math.ceil(shown.length / TEAM_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  /** Sends one invitation's change and says what it did; false when the server refused. */
  const send = (row: TeamRow, action: typeof resendInvitationAction, what: 'sent' | 'taken_back') =>
    run(async () => {
      setSending(row.key);
      setDone(null);
      const { email } = row;
      try {
        const result = await action({ invitationId: row.key });
        if (!result.ok) setDone({ email, what: result.error });
        else setDone(result.link ? { email, what: 'link', link: result.link } : { email, what });
        return result.ok;
      } catch {
        setDone({ email, what: 'failed' });
        return false;
      } finally {
        setSending(null);
      }
    });
  return {
    filter,
    counts: Object.fromEntries(
      TEAM_FILTERS.map((each) => [each, inTeamFilter(all, each).length]),
    ) as TeamView['counts'],
    onFilter: (next) => {
      setFilter(next);
      setPage(0);
    },
    rows: shown.slice(current * TEAM_PAGE_SIZE, (current + 1) * TEAM_PAGE_SIZE),
    total: shown.length,
    page: current,
    pages,
    onPage: setPage,
    now,
    emails,
    takingBack,
    onTakeBack: setTakingBack,
    onConfirmTakeBack: async () => {
      if (!takingBack) return false;
      const ok = (await send(takingBack, takeBackInvitationAction, 'taken_back')) === true;
      if (ok) setTakingBack(null);
      return ok;
    },
    onSendAgain: (row) => void send(row, resendInvitationAction, 'sent'),
    pending: sending,
    onCopy: (link) => void copyLink(link),
    done,
  };
}
