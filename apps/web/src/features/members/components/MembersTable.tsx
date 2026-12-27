'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Avatar,
  Button,
  Chip,
  DataTable,
  Dialog,
  DialogFooter,
  FilterTabs,
  Pager,
  PreviewConfirmCard,
  RowActions,
  Select,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { Briefcase, Clock, Pencil, Trash2 } from 'lucide-react';
import {
  ADD_ROLES,
  JOB_SCOPED,
  sees,
  TEAM_FILTERS,
  TEAM_PAGE_SIZE,
  type MemberDialog,
  type MemberRow,
  type MembersView,
  type Option,
  type When,
} from '../domain/members.ts';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { InviteLinkPanel, type InviteLinkPanelProps } from './InviteLinkPanel.tsx';
import { JobPicker } from './JobPicker.tsx';

/*
 * The team list, from docs/01-design/artboards/R-Team.dc.html (11.1, AIV-P2-208). Deviations:
 * - A member's row keeps its icon buttons (change role, edit jobs, remove) where the artboard draws "Open": the person
 *   page is AIV-P2-212 (#1962).
 * - No "Add many at once" (AIV-P2-210), no "Groups" tab (AIV-P2-216) and no "Let colleagues join by themselves" card
 *   (AIV-P2-218).
 * - No "Find a person" search: the list is 10 rows a page with its filters.
 * - Every row is one line (AGENTS.md 4): the email follows the name on the same line, and "Invited by you" follows an
 *   invited address, not a second line under it.
 * - The role is words, not a coloured chip: the artboard's violet chip for an interviewer is the assistant's colour
 *   (DESIGN.md), and a role is not a status.
 * - An interviewer's "Sees" says the jobs they are given, not "2 interviews": the interviews module has no count per
 *   person to read in the page's transaction. A recruiter's says "All jobs", not "3 jobs": groups are AIV-P2-216.
 * - Last active is a time with its zone ("Today 09:05 Gulf time"), not "3 days ago": a page that is not re-read would
 *   go stale, and a time is always shown with its zone (AGENTS.md 3.9). An invitation says when it was sent.
 * - "Take back" is confirmed in the shared preview card first: it ends a link a person may be about to use. Where no
 *   email is sent (OUTBOUND off), "Send again" reads "Make a new link" and the new link is shown once to copy.
 * - A row is 48 px, not 44: the artboard draws each person's avatar, and the shared Avatar's smallest size is 40 px. A
 *   list of more than one page therefore runs past the 484 px a table keeps (DESIGN.md "List pages").
 * - No job title under a person's name: "Add people" (R-TeamInvite) has no field for one, so none is set from Team.
 * - Below 640 px each row is a card headed by the person, its buttons last, which no artboard draws (AIV-P1-357).
 */

type MembersTableProps = {
  /** The list with its filter, page and changes; absent while the page loads or after its load failed. */
  view?: MembersView;
  jobs?: Option[];
  clients?: Option[] | null;
  /** Whether invitations go out by email here; where they do not, "Send again" gives a new link to copy. */
  emails?: boolean;
  /** The link "Send again" just made, shown once (AIV-P1-205). */
  link?: InviteLinkPanelProps | null;
  /** The table's skeleton while the page loads, or the failed load with "Try again". */
  state?: { loading: true } | { onRetry: () => void };
};

const Hidden = ({ name, value }: { name: string; value: string }) => <input type="hidden" name={name} value={value} />;

// One line: the name (or the invited address), then what tells two people apart.
function PersonCell({ row }: { row: MemberRow }) {
  const t = useTranslations('members.team');
  const name = row.name ?? row.email;
  const invited = row.invited;
  return (
    <span className="flex items-center gap-3">
      <Avatar name={name} />
      <b className="text-text">{row.self ? t('you', { name }) : invited ? row.email : name}</b>
      <span className="text-meta text-text-2">
        {invited
          ? invited.byYou
            ? t('invitedByYou')
            : invited.by
              ? t('invitedBy', { name: invited.by })
              : t('invitedByNobody')
          : row.name && row.email}
      </span>
    </span>
  );
}

function RoleCell({ row }: { row: MemberRow }) {
  return useTranslations('members')(`roles.${row.role}`);
}

function SeesCell({ row }: { row: MemberRow }) {
  const t = useTranslations('members');
  const seen = sees(row);
  if (seen.all) return t('table.allJobs');
  if (seen.first === null) return <span className="text-text-2">{t('table.noJobs')}</span>;
  return seen.more ? t('team.seesMore', { first: seen.first, more: seen.more }) : seen.first;
}

function LastActiveCell({ row }: { row: MemberRow }) {
  const t = useTranslations('members.team');
  const timeZone = zoneLabel(useTimeZone());
  const when = (prefix: 'lastActive' | 'invitedAt', { at, day }: When) =>
    t(`${prefix}.${day}`, { value: at, timeZone });
  // Status travels with an icon and a word (AGENTS.md 4).
  if (row.status === 'expired')
    return (
      <Chip tone="warn" icon={<Clock aria-hidden="true" className="size-3.5" />}>
        {t('linkEnded')}
      </Chip>
    );
  if (row.invited) return when('invitedAt', row.invited.at);
  return row.lastActive ? (
    when('lastActive', row.lastActive)
  ) : (
    <span className="text-text-2">{t('lastActive.never')}</span>
  );
}

type Row = MemberRow & { actions: ReactNode };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells = [
  { id: 'person', header: 'team.columns.person', nowrap: true, cell: (row) => <PersonCell row={row} /> },
  { id: 'role', header: 'table.role', nowrap: true, cell: (row) => <RoleCell row={row} /> },
  { id: 'sees', header: 'team.columns.sees', nowrap: true, cell: (row) => <SeesCell row={row} /> },
  { id: 'lastActive', header: 'team.columns.lastActive', nowrap: true, cell: (row) => <LastActiveCell row={row} /> },
  { id: 'actions', header: 'table.actions', actions: true, cell: (row) => row.actions },
] as const satisfies (Omit<DataTableColumn<Row>, 'header'> & { header: string })[];

const iconClass = 'size-4';

type MemberActionsProps = {
  row: MemberRow;
  view: MembersView;
  emails: boolean;
  /** Opens a dialog for the row from the button pressed, which gets the focus back when the dialog closes. */
  open: (kind: MemberDialog['kind']) => (event: MouseEvent<HTMLButtonElement>) => void;
};

/** A row's buttons: a member's role, jobs and removal; an invitation's "Send again" and "Take back". */
function MemberActions({ row, view, emails, open }: MemberActionsProps) {
  const t = useTranslations('members');
  const person = { person: row.label };
  if (row.kind === 'invitation')
    return (
      <span className="flex justify-end gap-2">
        <Button
          size="compact"
          disabled={view.pending}
          aria-label={t(emails ? 'team.sendAgainTo' : 'actions.newLinkFor', person)}
          onClick={() => view.onSendAgain(row)}
        >
          {t(emails ? 'team.sendAgain' : 'actions.newLink')}
        </Button>
        <Button
          size="compact"
          variant="ghost"
          disabled={view.pending}
          aria-label={t('team.takeBackFrom', person)}
          onClick={() => view.onTakeBack(row)}
        >
          {t('team.takeBack')}
        </Button>
      </span>
    );
  // The owner's role and membership change only by a hand-over (ADR-029 point 10); the server refuses them too.
  if (row.role === 'owner') return null;
  return (
    <RowActions
      actions={[
        {
          id: 'role',
          label: t('actions.changeRole'),
          name: t('actions.changeRoleFor', person),
          icon: <Pencil aria-hidden="true" className={iconClass} />,
          onClick: open('role'),
        },
        ...(JOB_SCOPED.includes(row.role)
          ? [
              {
                id: 'jobs',
                label: t('actions.editJobs'),
                name: t('actions.editJobsFor', person),
                icon: <Briefcase aria-hidden="true" className={iconClass} />,
                onClick: open('jobs'),
              },
            ]
          : []),
        ...(row.self
          ? []
          : [
              {
                id: 'remove',
                label: t('actions.remove'),
                name: t('actions.removeFor', person),
                icon: <Trash2 aria-hidden="true" className={iconClass} />,
                onClick: open('remove'),
              },
            ]),
      ]}
    />
  );
}

const noop = () => {};

/**
 * Everyone in the workspace (AIV-P2-208): each person's role, what they see and when they were last here, then the
 * invitations not accepted yet with who sent each; 10 rows a page, filtered by role. `state` shows the table's skeleton
 * while the page loads, or the failed load with "Try again".
 */
export function MembersTable({
  view,
  jobs = [],
  clients = null,
  emails = true,
  link = null,
  state,
}: MembersTableProps) {
  const t = useTranslations('members');
  const tForm = useTranslations('forms');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  // A member whose identity row is gone has no label; the buttons and dialogs still name someone.
  const named = (row: MemberRow) => (row.label ? row : { ...row, label: t('unknownMember') });
  const dialog = view?.dialog ?? null;
  const found = dialog && view?.rows.find((r) => r.id === dialog.id);
  const open = found && named(found);
  const action = view?.action;
  const pending = view?.pending ?? false;
  const onCloseDialog = view?.onCloseDialog ?? noop;
  // The dialogs have no trigger of their own: focus goes back to the row's button that opened it, or stays put if the
  // row is gone.
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = (event: Event) => {
    if (!opener.current?.isConnected) return;
    event.preventDefault();
    opener.current.focus();
  };
  const columns = cells.map((column) => ({ ...column, header: t(column.header) }));
  const withActions = (view?.rows ?? []).map(named).map((row) => ({
    ...row,
    actions: view && (
      <MemberActions
        row={row}
        view={view}
        emails={emails}
        open={(kind) => (event) => {
          opener.current = event.currentTarget;
          view.onOpenDialog({ kind, id: row.id });
        }}
      />
    ),
  }));
  const failure = view?.state;
  const error = failure?.error && (
    <p role="alert" className="text-body text-err-text">
      {t(`errors.${failure.feature ? 'limit' : failure.error}`)}
    </p>
  );
  const takingBack = view?.takingBack ? named(view.takingBack) : null;
  return (
    <div className="flex flex-col gap-3">
      {!dialog && error}
      {view && (
        <SuccessBanner>{view.said && t(`team.said.${view.said.what}`, { person: view.said.person })}</SuccessBanner>
      )}
      {link && <InviteLinkPanel {...link} />}
      {view && (
        <FilterTabs
          label={t('team.filterLabel')}
          tabs={TEAM_FILTERS.map((value) => ({ value, label: t(`team.filters.${value}`), count: view.counts[value] }))}
          value={view.filter}
          onValueChange={(value) => view.onFilter(TEAM_FILTERS.find((each) => each === value) ?? 'all')}
        />
      )}
      <DataTable
        fill
        caption={t('table.caption')}
        columns={columns}
        stackBelow={{
          title: 'person',
          action: 'actions',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={withActions}
        getRowId={(row) => row.id}
        emptyMessage={view?.filter === 'invited' ? t('team.emptyInvited') : t('team.empty')}
        {...(state && 'loading' in state && { loading: true, loadingLabel: t('team.loading') })}
        {...(state &&
          'onRetry' in state && {
            error: { message: t('team.error'), retryLabel: t('team.retry'), onRetry: state.onRetry },
          })}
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
          title={takingBack ? t('team.takeBackTitle', { person: takingBack.label }) : ''}
          open={takingBack !== null}
          onOpenChange={(next) => !next && view.onTakeBack(null)}
          closeLabel={t('actions.close')}
          confirmLabel={t('team.takeBack')}
          pendingLabel={t('team.takingBack')}
          cancelLabel={t('actions.cancel')}
          errorMessage={t('errors.failed')}
          consequence={t('team.takeBackConsequence')}
          onConfirm={view.onConfirmTakeBack}
          onCancel={noop}
        />
      )}
      {open && dialog.kind === 'role' && (
        <Dialog
          open
          onOpenChange={(next) => !next && onCloseDialog()}
          onCloseAutoFocus={returnFocus}
          closeLabel={t('actions.close')}
          title={t('roleDialog.title', { person: open.label })}
        >
          <form action={action} className="flex flex-col gap-4 pb-4">
            {error}
            <Hidden name="intent" value="role" />
            <Hidden name="userId" value={open.id} />
            <Select name="role" defaultValue={open.role} aria-label={t('actions.roleFor', { person: open.label })}>
              {ADD_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`roles.${r}`)}
                </option>
              ))}
            </Select>
            <DialogFooter>
              <Button type="button" onClick={onCloseDialog}>
                {t('actions.cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={pending}>
                {t('actions.changeRole')}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
      {open && dialog.kind !== 'role' && (
        <Dialog
          open
          onOpenChange={(next) => !next && onCloseDialog()}
          onCloseAutoFocus={returnFocus}
          closeLabel={t('actions.close')}
          title={t(dialog.kind === 'jobs' ? 'jobsDialog.title' : 'removeDialog.title', { person: open.label })}
          description={dialog.kind === 'remove' ? t('removeDialog.body') : undefined}
        >
          <form action={action} className="flex flex-col gap-4">
            <Hidden name="intent" value={dialog.kind} />
            <Hidden name="userId" value={open.id} />
            {dialog.kind === 'jobs' && (
              <JobPicker jobs={jobs} clients={clients} defaultJobIds={open.jobIds} defaultClientIds={open.clientIds} />
            )}
            <DialogFooter>
              {error && <div className="w-full">{error}</div>}
              <Button type="button" onClick={onCloseDialog}>
                {t('actions.cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={pending}>
                {dialog.kind === 'jobs' ? tForm('save') : t('removeDialog.confirm')}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </div>
  );
}
