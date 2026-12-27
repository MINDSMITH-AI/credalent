import { useTranslations } from '@credalent/i18n/react';
import { ASSIGNABLE_ROLES } from '@credalent/workspaces';
import { Button, DataTable, Dialog, DialogFooter, RowActions, Select, type DataTableColumn } from '@credalent/ui';
import { Briefcase, Link2, Pencil, Trash2, X } from 'lucide-react';
import {
  JOB_SCOPED,
  jobsCell,
  statusKey,
  type ManageState,
  type MemberDialog,
  type MemberRow,
  type Option,
} from '../domain/members.ts';
import { startTransition, useRef, type MouseEvent, type ReactNode } from 'react';
import { InviteLinkPanel, type InviteLinkPanelProps } from './InviteLinkPanel.tsx';
import { JobPicker } from './JobPicker.tsx';

// Not on the Settings artboard (AIV-P1-205, outbound email off): the "Link copied, not emailed" status and "Make a new
// link" on an invitation sent by link, and the copy-link panel above the table after it.
// AIV-P1-381: no "Edit" column. The artboard's Edit link opened one dialog for every change; each change is now an icon
// button in the last column, its words in a tooltip and its name. A row names the person, never their login.

type MembersTableProps = {
  rows: MemberRow[];
  jobs: Option[];
  clients: Option[] | null;
  action: (form: FormData) => void;
  state: ManageState;
  pending: boolean;
  dialog: MemberDialog | null;
  onOpenDialog: (dialog: MemberDialog) => void;
  onCloseDialog: () => void;
  /** The link "Make a new link" just made, shown once (AIV-P1-205). */
  link: InviteLinkPanelProps | null;
};

const Hidden = ({ name, value }: { name: string; value: string }) => <input type="hidden" name={name} value={value} />;

// The name (or the title shown in the app, "CPO, Payments") over the email, as the artboard draws it.
function MemberCell({ row }: { row: MemberRow }) {
  const detail = [row.name, row.title].filter(Boolean).join(' · ');
  return (
    <div className="flex min-w-45 flex-col">
      <span className="font-bold text-text">{detail || row.email}</span>
      {detail && <span className="text-meta text-text-2">{row.email}</span>}
    </div>
  );
}

// "Hiring owner · invited": an open invitation carries its state after the role.
function RoleCell({ row }: { row: MemberRow }) {
  const t = useTranslations('members');
  const role = t(`roles.${row.role}`);
  return row.kind === 'invitation' ? t(`roleStatus.${statusKey(row)}`, { role }) : role;
}

function JobsCell({ row }: { row: MemberRow }) {
  const t = useTranslations('members.table');
  return <span className="text-text-2">{jobsCell(row, { all: t('allJobs'), none: t('noJobs') })}</span>;
}

type Row = MemberRow & { actions: ReactNode };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'member' | 'role' | 'jobs' | 'actions' })[] = [
  { id: 'member', cell: (row) => <MemberCell row={row} /> },
  { id: 'role', cell: (row) => <RoleCell row={row} /> },
  { id: 'jobs', cell: (row) => <JobsCell row={row} /> },
  { id: 'actions', actions: true, cell: (row) => row.actions },
];

const iconClass = 'size-4';

type MemberActionsProps = Pick<MembersTableProps, 'action' | 'pending'> & {
  row: MemberRow;
  /** Opens a dialog for the row from the button pressed, which gets the focus back when the dialog closes. */
  open: (kind: MemberDialog['kind']) => (event: MouseEvent<HTMLButtonElement>) => void;
};

/** A row's icon buttons: a member's role, jobs and removal; an invitation's new link and revoke. */
function MemberActions({ row, action, pending, open }: MemberActionsProps) {
  const t = useTranslations('members.actions');
  const send = (intent: 'reissue' | 'revoke') => () => {
    const data = new FormData();
    data.set('intent', intent);
    data.set('invitationId', row.id);
    startTransition(() => action(data));
  };
  const person = { person: row.label };
  if (row.kind === 'invitation')
    return (
      <RowActions
        actions={[
          ...(row.channel === 'link'
            ? [
                {
                  id: 'reissue',
                  label: t('newLink'),
                  name: t('newLinkFor', person),
                  icon: <Link2 aria-hidden="true" className={iconClass} />,
                  disabled: pending,
                  onClick: send('reissue'),
                },
              ]
            : []),
          {
            id: 'revoke',
            label: t('revoke'),
            name: t('revokeFor', person),
            icon: <X aria-hidden="true" className={iconClass} />,
            disabled: pending,
            onClick: send('revoke'),
          },
        ]}
      />
    );
  // The owner's role and membership change only by a hand-over (ADR-029 point 10); the server refuses them too.
  if (row.role === 'owner') return null;
  return (
    <RowActions
      actions={[
        {
          id: 'role',
          label: t('changeRole'),
          name: t('changeRoleFor', person),
          icon: <Pencil aria-hidden="true" className={iconClass} />,
          onClick: open('role'),
        },
        ...(JOB_SCOPED.includes(row.role)
          ? [
              {
                id: 'jobs',
                label: t('editJobs'),
                name: t('editJobsFor', person),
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
                label: t('remove'),
                name: t('removeFor', person),
                icon: <Trash2 aria-hidden="true" className={iconClass} />,
                onClick: open('remove'),
              },
            ]),
      ]}
    />
  );
}

/**
 * Members and open invitations (AIV-P1-003, re-ported to the Settings artboard in AIV-P1-108): each row's member, role
 * ("Hiring owner · invited"), the jobs they can see ("All jobs", or the job and client names), and its icon buttons: a
 * member's role, a hiring owner's or interviewer's jobs, removing the member; an invitation's "Make a new link" for one
 * sent by link (AIV-P1-205), and revoke. Deviation (AIV-P1-357): below 640 px each row is a card headed by the member,
 * its icon buttons last, which no artboard draws.
 */
export function MembersTable(props: MembersTableProps) {
  const { rows, jobs, clients, action, state, pending, dialog, onOpenDialog, onCloseDialog, link } = props;
  const t = useTranslations('members');
  const tForm = useTranslations('forms');
  const tc = useTranslations('tableCards');
  // A member whose identity row is gone has no label; the buttons and dialogs still name someone.
  const named = rows.map((row) => (row.label ? row : { ...row, label: t('unknownMember') }));
  const open = dialog && named.find((r) => r.id === dialog.id);
  // The dialogs have no trigger of their own: focus goes back to the row's button that opened it, or stays put if the
  // row is gone.
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = (event: Event) => {
    if (!opener.current?.isConnected) return;
    event.preventDefault();
    opener.current.focus();
  };
  const columns = cells.map((column) => ({ ...column, header: t(`table.${column.id}`) }));
  const withActions = named.map((row) => ({
    ...row,
    actions: (
      <MemberActions
        row={row}
        action={action}
        pending={pending}
        open={(kind) => (event) => {
          opener.current = event.currentTarget;
          onOpenDialog({ kind, id: row.id });
        }}
      />
    ),
  }));
  const error = state.error && (
    <p role="alert" className="text-body text-err-text">
      {t(`errors.${state.feature ? 'limit' : state.error}`)}
    </p>
  );
  return (
    <div className="flex flex-col gap-3">
      {!dialog && error}
      {link && <InviteLinkPanel {...link} />}
      <DataTable
        caption={t('table.caption')}
        columns={columns}
        stackBelow={{
          title: 'member',
          action: 'actions',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={withActions}
        getRowId={(row) => row.id}
        emptyMessage={t('table.empty')}
      />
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
              {ASSIGNABLE_ROLES.map((r) => (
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
