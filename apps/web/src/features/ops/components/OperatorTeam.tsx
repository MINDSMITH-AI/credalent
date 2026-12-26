'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Avatar, Card, Chip, DataTable, FilterTabs, Pager, type DataTableColumn } from '@credalent/ui';
import { CirclePause, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { dayWord, TEAM_FILTERS, TEAM_PAGE_SIZE, type TeamRow, type TeamView } from '../domain/team.ts';

/*
 * The operator team, from docs/01-design/artboards/A-Team.dc.html (9.1, AIV-P2-201). Deviations:
 * - No "Add people" button, no "Open" on a row, and no invited row with "Send again" and "Take back": AIV-P2-202 and
 *   AIV-P2-203 build them. "Invited" is a filter that holds nobody yet ("Nobody is waiting to join.").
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

type Row = TeamRow & { now: Date };
type ColumnId = 'person' | 'email' | 'role' | 'twoStep' | 'lastActive';

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: ColumnId })[] = [
  { id: 'person', nowrap: true, cell: (row) => <PersonCell row={row} /> },
  { id: 'email', nowrap: true, cell: (row) => row.email },
  { id: 'role', nowrap: true, cell: (row) => <RoleCell row={row} /> },
  { id: 'twoStep', nowrap: true, cell: (row) => <TwoStepCell row={row} /> },
  { id: 'lastActive', nowrap: true, cell: (row) => <LastActiveCell row={row} /> },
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
  return (
    <div className="flex flex-col gap-4">
      {view && (
        <FilterTabs
          label={t('filterLabel')}
          tabs={TEAM_FILTERS.map((value) => ({ value, label: t(`filters.${value}`), count: view.counts[value] }))}
          value={view.filter}
          onValueChange={(value) => view.onFilter(TEAM_FILTERS.find((each) => each === value) ?? 'all')}
        />
      )}
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={view ? view.rows.map((row) => ({ ...row, now: view.now })) : []}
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
    </div>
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
function useWhen(prefix: 'twoStep' | 'lastActive') {
  const t = useTranslations('ops.team');
  const timeZone = useTimeZone();
  return (at: Date, now: Date) =>
    t(`${prefix}.${dayWord(at, now, timeZone)}`, { value: at, timeZone: zoneLabel(timeZone) });
}

function TwoStepCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  const when = useWhen('twoStep');
  return row.mfaAt
    ? withIcon(<ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-ok-text" />, when(row.mfaAt, row.now))
    : withIcon(<ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-warn-text" />, t('twoStep.never'));
}

function LastActiveCell({ row }: { row: Row }) {
  const t = useTranslations('ops.team');
  const when = useWhen('lastActive');
  return row.lastActiveAt ? (
    when(row.lastActiveAt, row.now)
  ) : (
    <span className="text-text-2">{t('lastActive.never')}</span>
  );
}
