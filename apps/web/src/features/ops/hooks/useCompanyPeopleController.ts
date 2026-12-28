import { useState } from 'react';
import { usePending } from '@/features/pending/index.ts';
import {
  inPeopleFilter,
  PEOPLE_FILTERS,
  PEOPLE_PAGE_SIZE,
  type CompanyPeopleView,
  type CompanyPersonRow,
  type PeopleFilter,
  type PeopleSendResult,
} from '../domain/companyPeople.ts';
import { helpToSignInAction, resendCompanyInvitationAction } from '../services/companyPeople.ts';

/**
 * A company's people (AIV-P2-204): the filter and the page, both in the browser; the rows came with the page. "Help to
 * sign in" is confirmed first; an invitation's "Send again" is sent at once (it only renews what was already sent).
 */
export function useCompanyPeopleController(
  workspaceId: string,
  all: CompanyPersonRow[],
  now: Date,
  help: CompanyPeopleView['help'],
): CompanyPeopleView {
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const [page, setPage] = useState(0);
  const [helping, setHelping] = useState<CompanyPersonRow | null>(null);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<CompanyPeopleView['failed']>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [, run] = usePending();
  const shown = inPeopleFilter(all, filter);
  const pages = Math.max(1, Math.ceil(shown.length / PEOPLE_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  /** Sends one row's email and says what happened; undefined when another send was still running and this one was dropped. */
  const send = (row: CompanyPersonRow, action: () => Promise<PeopleSendResult>) =>
    run(async () => {
      setSending(row.key);
      setFailed(null);
      const result = await action().catch((): PeopleSendResult => ({ ok: false, error: 'failed' }));
      setSending(null);
      // The person already has the email from within the hour: the button says so too.
      // shortcut: the rows are those the page came with, so after "Send again" an ended invitation still reads "Link
      // ended" beside "Email sent" until a reload; refresh the route here if operators trip on it.
      if (result.ok || result.error === 'limited') setSent((before) => new Set(before).add(row.key));
      if (!result.ok) setFailed({ row, error: result.error });
      return true;
    });
  return {
    filter,
    counts: Object.fromEntries(
      PEOPLE_FILTERS.map((each) => [each, inPeopleFilter(all, each).length]),
    ) as CompanyPeopleView['counts'],
    onFilter: (next) => {
      setFilter(next);
      setPage(0);
    },
    rows: shown.slice(current * PEOPLE_PAGE_SIZE, (current + 1) * PEOPLE_PAGE_SIZE),
    total: shown.length,
    page: current,
    pages,
    onPage: setPage,
    now,
    help,
    helping,
    onHelp: setHelping,
    onConfirmHelp: async () => {
      if (!helping) return false;
      const ran = await send(helping, () => helpToSignInAction({ workspaceId, userId: helping.key }));
      // Dropped because another send was still on its way (usePending): say so, never close as if it had gone.
      if (!ran) setFailed({ row: helping, error: 'busy' });
      // Sent or not, the card closes: the line above the list says why nothing went.
      setHelping(null);
      return true;
    },
    onSendAgain: (row) => void send(row, () => resendCompanyInvitationAction({ workspaceId, invitationId: row.key })),
    sent,
    pending: sending,
    failed,
  };
}
