'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Avatar,
  Button,
  buttonClassName,
  Card,
  Chip,
  DataTable,
  FilterTabs,
  Pager,
  PreviewConfirmCard,
  type DataTableColumn,
} from '@credalent/ui';
import { Check, CirclePause, Clock, X } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  PEOPLE_FILTERS,
  PEOPLE_PAGE_SIZE,
  type CompanyPeopleView,
  type CompanyPersonRow,
} from '../domain/companyPeople.ts';
import { dayWord } from '../domain/team.ts';

/*
 * The people in a customer company, from docs/01-design/artboards/A-WorkspacePeople.dc.html (2.3, AIV-P2-204).
 * Deviations:
 * - The "Places" and "Change the owner" cards (AIV-P2-205, CompanyPlacesCard.tsx and CompanyOwnerCard.tsx, each with
 *   its own deviations) are given only to a role that may do them, and "Give more places" in "You can" with the first:
 *   the artboard draws the page as an operator Owner sees it. "Change owner" on the Owner's row is a link to that card
 *   and sits beside "Help to sign in", which the artboard leaves out there: an owner who is only locked out is helped
 *   to sign in like anyone else.
 * - The email is a column of its own, not a second line under the name, and an invited row says "Invited by Ayesha
 *   Perera" where a name would be, with the address in the Email column: every row is one line (AGENTS.md 4). The
 *   inviter's whole name is shown, as the operator team's list does.
 * - The role is plain words, not a coloured chip: violet is the assistant's alone and green reads as a status
 *   (DESIGN.md); the Owner and admins are found with the filter.
 * - Last active is a time with its zone ("Today 10:05 Gulf time"), not "Now" or "3 days ago": a page that is not
 *   re-read would go stale, and a time is always shown with its zone (AGENTS.md 3.9). An invitation shows when it was
 *   sent there, or "Link ended" with its icon.
 * - "Help to sign in" is confirmed in the shared preview card first (the ticket: "after a preview"); the artboard sends
 *   at once. "Send again" is sent at once: it renews what was already sent.
 * - The Help column is left out for a role that may not send (Sales), where no email is sent (OUTBOUND off) and for a
 *   workspace that is not active; the last two are said once above the list, not on every row (AGENTS.md 4). "You
 *   can: Help someone sign in" is shown only where the buttons are. A paused person has no button.
 * - A button's accessible name starts with its visible words ("Help to sign in: Olivia Thompson"), where the
 *   artboard names it "Help Olivia Thompson sign in" (WCAG 2.5.3).
 * - The filter is the shared underlined tab row with its counts, not the segmented control: six choices do not fit one.
 * - A paused person shows "Paused" with its icon beside the role; the artboard draws nobody paused.
 * - The "You can" card sits beside the list only from 1536 px; below that it is under it, so the six columns are
 *   not cut off in their panel (AGENTS.md 4). The artboard draws it beside the list at 1440 px, with five columns.
 */

type Row = CompanyPersonRow & { view: CompanyPeopleView; changeOwner: boolean };
type ColumnId = 'person' | 'email' | 'role' | 'lastActive' | 'place' | 'help';

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: ColumnId })[] = [
  { id: 'person', nowrap: true, cell: (row) => <PersonCell row={row} /> },
  { id: 'email', nowrap: true, cell: (row) => row.email },
  { id: 'role', nowrap: true, cell: (row) => <RoleCell row={row} /> },
  { id: 'lastActive', nowrap: true, cell: (row) => <LastActiveCell row={row} /> },
  { id: 'place', nowrap: true, cell: (row) => <PlaceCell place={row.place} /> },
  { id: 'help', actions: true, cell: (row) => <HelpCell row={row} /> },
];

/**
 * The list: who is in the company, their role there, when they were last active and whether they use a place.
 * `state` shows the table's skeleton while the page loads, or the failed load with "Try again".
 */
export function CompanyPeople({
  view,
  state,
  cards,
  can,
}: {
  view?: CompanyPeopleView;
  state?: { loading: true } | { onRetry: () => void };
  /** The "Places" and "Change the owner" cards (AIV-P2-205), for a role that may do them. */
  cards?: ReactNode;
  /** Which of the two the viewer's role may do: "Give more places" in "You can", "Change owner" on the owner's row. */
  can?: { places: boolean; owner: boolean };
}) {
  const t = useTranslations('ops.companyPeople');
  const tp = useTranslations('pager');
  const columns = cells
    .filter((column) => column.id !== 'help' || view?.help === 'on' || can?.owner)
    .map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  return (
    <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {view?.help === 'off' && <p className="text-body text-text-2">{t('noEmail')}</p>}
        {view?.help === 'not_active' && <p className="text-body text-text-2">{t('notActive')}</p>}
        {view?.failed && (
          <p role="alert" className="text-body text-err-text">
            {t(`errors.${view.failed.error}`, { name: name(view.failed.row) })}
          </p>
        )}
        {view && (
          <FilterTabs
            label={t('filterLabel')}
            tabs={PEOPLE_FILTERS.map((value) => ({ value, label: t(`filters.${value}`), count: view.counts[value] }))}
            value={view.filter}
            onValueChange={(value) => view.onFilter(PEOPLE_FILTERS.find((each) => each === value) ?? 'all')}
          />
        )}
        <DataTable
          caption={t('caption')}
          columns={columns}
          rows={view ? view.rows.map((row) => ({ ...row, view, changeOwner: !!can?.owner })) : []}
          getRowId={(row) => row.key}
          emptyMessage={view?.filter === 'invited' ? t('emptyInvited') : t('empty')}
          {...(state && 'loading' in state && { loading: true, loadingLabel: t('loading') })}
          {...(state &&
            'onRetry' in state && { error: { message: t('error'), retryLabel: t('retry'), onRetry: state.onRetry } })}
          footer={
            view && (
              <Pager
                page={view.page}
                pages={view.pages}
                onPage={view.onPage}
                summary={tp('summary', {
                  from: view.page * PEOPLE_PAGE_SIZE + 1,
                  to: view.page * PEOPLE_PAGE_SIZE + view.rows.length,
                  total: view.total,
                })}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: view.page + 1, pages: view.pages })}
              />
            )
          }
        />
        {view && (
          <PreviewConfirmCard
            title={view.helping ? t('helpTitle', { name: name(view.helping) }) : ''}
            open={view.helping !== null}
            onOpenChange={(next) => !next && view.onHelp(null)}
            closeLabel={t('close')}
            confirmLabel={t('confirmHelp')}
            pendingLabel={t('sending')}
            cancelLabel={t('cancel')}
            errorMessage={t('errors.failed')}
            consequence={t('helpConsequence', { name: name(view.helping) })}
            onConfirm={view.onConfirmHelp}
            onCancel={noop}
          />
        )}
      </div>
      <div className="flex flex-col gap-4">
        {cards}
        <Card title={t('limits.can')} level={2} contentClassName="flex flex-col gap-2">
          <ul className="flex flex-col gap-2 text-body text-text">
            {(['see', 'helpSignIn', 'givePlaces'] as const)
              .filter((line) => line === 'see' || (line === 'helpSignIn' ? view?.help === 'on' : can?.places))
              .map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-ok-text" />
                  {t(`limits.${line}`)}
                </li>
              ))}
          </ul>
          <h3 className="mt-2 text-label font-bold text-text">{t('limits.cannot')}</h3>
          <ul className="flex flex-col gap-2 text-body text-text-2">
            {(['candidates', 'access'] as const).map((line) => (
              <li key={line} className="flex items-start gap-2">
                <X aria-hidden="true" className="mt-1 size-4 shrink-0" />
                {t(`limits.${line}`)}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

const noop = () => {};
/** Who a line is about: their name, or the address of someone with none. */
const name = (row: CompanyPersonRow | null | undefined) => row?.name ?? row?.email ?? '';

function PersonCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  if (row.invited)
    return (
      <span className="flex items-center gap-3 text-text-2">
        <Avatar name={row.email} />
        {row.invited.by ? t('invited.by', { name: row.invited.by }) : t('invited.byNobody')}
      </span>
    );
  return (
    <span className="flex items-center gap-3">
      <Avatar name={row.name ?? ''} />
      <span className={row.name ? 'font-bold text-text' : 'text-text-2'}>{row.name ?? t('noName')}</span>
    </span>
  );
}

/** The workspace role in the members page's own words; a role this page has no word for yet is shown as stored. */
function RoleCell({ row }: { row: Row }) {
  const t = useTranslations('members.roles');
  const tt = useTranslations('ops.team');
  const known = row.role as 'admin';
  return (
    <span className="flex items-center gap-2">
      {t.has(known) ? t(known) : row.role}
      {row.paused && (
        <Chip tone="neutral" icon={<CirclePause aria-hidden="true" className="size-3.5" />}>
          {tt('paused')}
        </Chip>
      )}
    </span>
  );
}

function LastActiveCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  const tc = useTranslations('ops.companyPeople');
  const timeZone = useTimeZone();
  const when = (prefix: 'lastActive' | 'invited.at', at: Date) =>
    t(`${prefix}.${dayWord(at, row.view.now, timeZone)}`, { value: at, timeZone: zoneLabel(timeZone) });
  if (row.invited)
    return row.invited.expired ? (
      <Chip tone="warn" icon={<Clock aria-hidden="true" className="size-3.5" />}>
        {tc('linkEnded')}
      </Chip>
    ) : (
      when('invited.at', row.invited.at)
    );
  return row.lastActiveAt ? (
    when('lastActive', row.lastActiveAt)
  ) : (
    <span className="text-text-2">{t('lastActive.never')}</span>
  );
}

function PlaceCell({ place }: { place: CompanyPersonRow['place'] }) {
  const t = useTranslations('ops.companyPeople');
  return <span className={place === 'used' ? 'text-text' : 'text-text-2'}>{t(`place.${place}`)}</span>;
}

/** "Help to sign in" on a member, "Send again" on an invitation; "Email sent" once it went in this visit. */
function HelpCell({ row }: { row: Row }) {
  const t = useTranslations('ops.companyPeople');
  const who = name(row);
  const help = row.view.help === 'on' ? <HelpButton row={row} /> : null;
  if (!(row.changeOwner && row.role === 'owner')) return help;
  return (
    <span className="flex flex-nowrap justify-end gap-2 whitespace-nowrap">
      <a
        href="#owner"
        className={buttonClassName('secondary', 'compact')}
        aria-label={t('changeOwnerOf', { name: who })}
      >
        {t('changeOwner')}
      </a>
      {help}
    </span>
  );
}

function HelpButton({ row }: { row: Row }) {
  const t = useTranslations('ops.companyPeople');
  const { view } = row;
  const who = name(row);
  if (view.sent.has(row.key))
    return (
      <Button size="compact" disabled aria-label={t('sentTo', { name: who })}>
        {t('sent')}
      </Button>
    );
  // A paused person is refused on sign-in until the company resumes them: no email would help.
  if (row.paused) return null;
  return row.invited ? (
    <Button
      size="compact"
      disabled={view.pending !== null}
      aria-label={t('sendAgainTo', { name: who })}
      onClick={() => view.onSendAgain(row)}
    >
      {t('sendAgain')}
    </Button>
  ) : (
    <Button size="compact" aria-label={t('helpFor', { name: who })} onClick={() => view.onHelp(row)}>
      {t('help')}
    </Button>
  );
}
