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
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { CirclePause, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { dayWord, TEAM_FILTERS, TEAM_PAGE_SIZE, type TeamRow, type TeamView } from '../domain/team.ts';
import { CopyLinkRow } from './TeamParts.tsx';

/*
 * The operator team, from docs/01-design/artboards/A-Team.dc.html (9.1, AIV-P2-201; "Add people", "Open" and the
 * invited rows with "Send again" and "Take back": AIV-P2-202, AIV-P2-203). Deviations:
 * - An invited row says "Invited by Pia Platform" where a name would be, with the address in the Email column, not the
 *   address as the name with "Invited by Lina" under it: every row is one line (AGENTS.md 4). The inviter's whole
 *   name is shown, as the ticket's Gherkin words it.
 * - "Take back" is confirmed in the shared preview card first: it ends a link a person may be about to use. Where no
 *   email is sent (OUTBOUND off), "Send again" reads "New link" and the new link is shown once to copy.
 * - An invitation whose link no longer works (its 7 days passed, its inviter may no longer invite, or its last day
 *   passed) says "Not joined, link ended" in place of "Not joined yet".
 * - A row offers only what the viewer may do by the team rules: an Admin gets no "Send again" or "Take back" on an
 *   Owner invitation, and nobody "Send again" on an Owner invitation that ran out (it is asked for again).
 * - A configured Owner who has not signed in yet has no "Open": they have no team row, and an address never carries an
 *   email.
 * - No "Find a person" search: the list is 10 rows a page with its filters, and the team is small.
 * - No banner "Tom B has not set up two-step sign-in. He loses access on 29 December" and no "Remind him": the app cannot
 *   see whether a second factor is set up, and there is no grace period (ADR-029 point 5). The column says when one was
 *   last used on a console sign-in, or "Not used yet", in place of the artboard's "On" and "Not set up".
 * - "last used", not the ticket's "proven": the wording test refuses "proven" anywhere (AIV-P1-323).
 * - The email is a column of its own, not a second line under the name: every row is one line (AGENTS.md 4).
 * - Last active is a time with its zone ("Today 09:05 Gulf time"), not "25 min ago": a page that is not re-read would
 *   go stale, and a time is always shown with its zone (AGENTS.md 3.9).
 * - A paused person shows "Paused" with its icon beside the role; the artboard draws nobody paused.
 * - The third note drops "They must ask the workspace": asking gives a read-only view of a workspace's setup
 *   (ADR-030), never a CV or a score, so the sentence would promise what no role gets. The Roles page says it.
 */

type Row = TeamRow & { now: Date; actions: ReactNode };
type ColumnId = 'person' | 'email' | 'role' | 'twoStep' | 'lastActive' | 'actions';

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: ColumnId })[] = [
  { id: 'person', nowrap: true, cell: (row) => <PersonCell row={row} /> },
  { id: 'email', nowrap: true, cell: (row) => row.email },
  { id: 'role', nowrap: true, cell: (row) => <RoleCell row={row} /> },
  { id: 'twoStep', nowrap: true, cell: (row) => <TwoStepCell row={row} /> },
  { id: 'lastActive', nowrap: true, cell: (row) => <LastActiveCell row={row} /> },
  { id: 'actions', actions: true, cell: (row) => row.actions },
];

/** "People" and "Roles": two pages of one section, so links, with the current one marked. */
export function TeamTabs({ current }: { current: 'people' | 'roles' }) {
  const t = useTranslations('ops.team');
  const tab = (id: 'people' | 'roles', href: Route, label: string) => (
    <Link
      href={href}
      aria-current={current === id ? 'page' : undefined}
      className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-label font-bold text-text-2 hover:text-text aria-[current=page]:border-brand aria-[current=page]:text-brand-text"
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label={t('tabsLabel')} className="flex gap-1 border-b border-border">
      {tab('people', '/ops/team', t('people'))}
      {tab('roles', '/ops/team/roles', t('rolesTab'))}
    </nav>
  );
}

/**
 * The team list: who is on the team, their role, when a second factor was last used and when they were last active.
 * `state` shows the table's skeleton while the page loads, or the failed load with "Try again".
 */
export function OperatorTeam({
  view,
  state,
}: {
  view?: TeamView;
  state?: { loading: true } | { onRetry: () => void };
}) {
  const t = useTranslations('ops.team');
  const tp = useTranslations('pager');
  const columns = cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  const done = view?.done;
  return (
    <div className="flex flex-col gap-4">
      {view && (
        <SuccessBanner>
          {done?.what === 'sent' && t('invited.sentAgain', { email: done.email })}
          {done?.what === 'taken_back' && t('invited.takenBack', { email: done.email })}
          {done?.what === 'link' && (
            <span className="flex min-w-0 flex-1 flex-col gap-2">
              {t('invited.newLink', { email: done.email })}
              <CopyLinkRow label={t('invited.linkFor', { email: done.email })} link={done.link} onCopy={view.onCopy} />
            </span>
          )}
        </SuccessBanner>
      )}
      {(done?.what === 'gone' || done?.what === 'expired' || done?.what === 'past' || done?.what === 'failed') && (
        <p role="alert" className="text-body text-err-text">
          {t(`invited.${done.what === 'expired' ? 'ranOut' : done.what === 'past' ? 'dayPassed' : done.what}`, {
            email: done.email,
          })}
        </p>
      )}
      {view && (
        <FilterTabs
          label={t('filterLabel')}
          tabs={TEAM_FILTERS.map((value) => ({ value, label: t(`filters.${value}`), count: view.counts[value] }))}
          value={view.filter}
          onValueChange={(value) => view.onFilter(TEAM_FILTERS.find((each) => each === value) ?? 'all')}
        />
      )}
      <DataTable
        fill
        caption={t('caption')}
        columns={columns}
        rows={
          view ? view.rows.map((row) => ({ ...row, now: view.now, actions: <RowActions row={row} view={view} /> })) : []
        }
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
                from: view.page * TEAM_PAGE_SIZE + 1,
                to: view.page * TEAM_PAGE_SIZE + view.rows.length,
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
          title={view.takingBack ? t('invited.takeBackTitle', { email: view.takingBack.email }) : ''}
          open={view.takingBack !== null}
          onOpenChange={(next) => !next && view.onTakeBack(null)}
          closeLabel={t('close')}
          confirmLabel={t('invited.takeBack')}
          pendingLabel={t('saving')}
          cancelLabel={t('cancel')}
          errorMessage={t('invited.failed', { email: view.takingBack?.email ?? '' })}
          consequence={t('invited.takeBackConsequence')}
          onConfirm={view.onConfirmTakeBack}
          onCancel={noop}
        />
      )}
    </div>
  );
}

const noop = () => {};

/** "Open" on a person; "Send again" and "Take back" on an invitation. */
function RowActions({ row, view }: { row: TeamRow; view: TeamView }) {
  const t = useTranslations('ops.team');
  if (row.invited)
    return (
      <span className="flex justify-end gap-2">
        {row.invited.may.sendAgain && (
          <Button
            size="compact"
            disabled={view.pending === row.key}
            aria-label={t(view.emails ? 'invited.sendAgainTo' : 'invited.newLinkFor', { email: row.email })}
            onClick={() => view.onSendAgain(row)}
          >
            {t(view.emails ? 'invited.sendAgain' : 'invited.newLinkButton')}
          </Button>
        )}
        {row.invited.may.takeBack && (
          <Button
            size="compact"
            variant="ghost"
            disabled={view.pending === row.key}
            aria-label={t('invited.takeBackFrom', { email: row.email })}
            onClick={() => view.onTakeBack(row)}
          >
            {t('invited.takeBack')}
          </Button>
        )}
      </span>
    );
  return (
    row.openId && (
      <Link
        href={`/ops/team/${row.openId}` as Route}
        aria-label={t('openPerson', { name: row.name ?? row.email })}
        className={buttonClassName('secondary', 'compact')}
      >
        {t('open')}
      </Link>
    )
  );
}

/** The three rules of the team, beside the list. */
export function TeamNotes() {
  const t = useTranslations('ops.team');
  return (
    <aside aria-label={t('notesLabel')} className="grid gap-4 md:grid-cols-3">
      {(['owners', 'twoStep', 'candidates'] as const).map((note) => (
        <Card key={note} title={t(`notes.${note}.title`)} level={2}>
          <p className="text-body text-text-2">{t(`notes.${note}.body`)}</p>
        </Card>
      ))}
    </aside>
  );
}

function PersonCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  if (row.invited)
    return (
      <span className="flex items-center gap-3 text-text-2">
        <Avatar name={row.email} />
        {row.invited.by ? t('invited.by', { name: row.invited.by }) : t('invited.byNobody')}
      </span>
    );
  const name = row.name ?? t('noName');
  return (
    <span className="flex items-center gap-3">
      <Avatar name={row.name ?? ''} />
      <span className={row.name ? 'font-bold text-text' : 'text-text-2'}>{row.you ? t('you', { name }) : name}</span>
    </span>
  );
}

const withIcon = (icon: ReactNode, words: ReactNode) => (
  <span className="inline-flex items-center gap-1.5">
    {icon}
    {words}
  </span>
);

function RoleCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  return (
    <span className="flex items-center gap-2">
      {t(`roles.${row.role}.name`)}
      {row.paused && (
        <Chip tone="neutral" icon={<CirclePause aria-hidden="true" className="size-3.5" />}>
          {t('paused')}
        </Chip>
      )}
    </span>
  );
}

/** "Today 09:20 Gulf time", "Yesterday 17:05 Gulf time" or the date, in the viewer's time zone. */
function useWhen(prefix: 'twoStep' | 'lastActive' | 'invited.at') {
  const t = useTranslations('ops.team');
  const timeZone = useTimeZone();
  return (at: Date, now: Date) =>
    t(`${prefix}.${dayWord(at, now, timeZone)}`, { value: at, timeZone: zoneLabel(timeZone) });
}

function TwoStepCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  const when = useWhen('twoStep');
  if (row.invited)
    return <span className="text-text-2">{t(row.invited.expired ? 'invited.expired' : 'invited.notJoined')}</span>;
  return row.mfaAt
    ? withIcon(<ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-ok-text" />, when(row.mfaAt, row.now))
    : withIcon(<ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-warn-text" />, t('twoStep.never'));
}

function LastActiveCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  const when = useWhen('lastActive');
  const invitedWhen = useWhen('invited.at');
  if (row.invited) return invitedWhen(row.invited.at, row.now);
  return row.lastActiveAt ? (
    when(row.lastActiveAt, row.now)
  ) : (
    <span className="text-text-2">{t('lastActive.never')}</span>
  );
}
