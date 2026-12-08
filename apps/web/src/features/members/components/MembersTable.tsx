import { useTranslations } from '@credalent/i18n/react';
import { ROLES } from '@credalent/workspaces';
import { Button, DataTable, Dialog, DialogFooter, Select, type DataTableColumn } from '@credalent/ui';
import {
  JOB_SCOPED,
  jobsCell,
  statusKey,
  type ManageState,
  type MemberDialog,
  type MemberRow,
  type Option,
} from '../domain/members.ts';
import { useRef, type ReactNode } from 'react';
import { InviteLinkPanel, type InviteLinkPanelProps } from './InviteLinkPanel.tsx';
import { JobPicker } from './JobPicker.tsx';

// Not on the Settings artboard (AIV-P1-205, outbound email off): the "Link copied, not emailed" status and "Make a new
// link" on an invitation sent by link, and the copy-link panel above the table after it.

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

type RowActions = Pick<MembersTableProps, 'action' | 'pending' | 'onOpenDialog'>;

const Hidden = ({ name, value }: { name: string; value: string }) => <input type="hidden" name={name} value={value} />;

// The name (or the title shown in the app, "CPO, Payments") over the email, as the artboard draws it.
function MemberCell({ row }: { row: MemberRow }) {
  const detail = [row.name, row.title].filter(Boolean).join(' · ');
  return (
    <div className="flex min-w-45 flex-col">
      <span className="font-semibold text-text">{detail || row.email}</span>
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

type Row = MemberRow & { edit: ReactNode };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'member' | 'role' | 'jobs' | 'edit' })[] = [
  { id: 'member', cell: (row) => <MemberCell row={row} /> },
  { id: 'role', cell: (row) => <RoleCell row={row} /> },
  { id: 'jobs', cell: (row) => <JobsCell row={row} /> },
  { id: 'edit', cell: (row) => row.edit },
];

function ActionsCell({ row, action, pending, onOpenDialog }: RowActions & { row: MemberRow }) {
  const t = useTranslations('members');
  if (row.kind === 'invitation')
    return (
      <div className="flex flex-wrap items-center gap-2">
        {row.channel === 'link' && (
          <form action={action}>
            <Hidden name="intent" value="reissue" />
            <Hidden name="invitationId" value={row.id} />
            <Button
              type="submit"
              size="compact"
              disabled={pending}
              aria-label={t('actions.newLinkFor', { email: row.email })}
            >
              {t('actions.newLink')}
            </Button>
          </form>
        )}
        <form action={action}>
          <Hidden name="intent" value="revoke" />
          <Hidden name="invitationId" value={row.id} />
          <Button
            type="submit"
            size="compact"
            disabled={pending}
            aria-label={t('actions.revokeFor', { email: row.email })}
          >
            {t('actions.revoke')}
          </Button>
        </form>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={action} className="flex items-center gap-2">
        <Hidden name="intent" value="role" />
        <Hidden name="userId" value={row.id} />
        <Select name="role" defaultValue={row.role} aria-label={t('actions.roleFor', { email: row.email })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`roles.${r}`)}
            </option>
          ))}
        </Select>
        <Button type="submit" size="compact" disabled={pending}>
          {t('actions.changeRole')}
        </Button>
      </form>
      {JOB_SCOPED.includes(row.role) && (
        <Button
          size="compact"
          aria-label={t('actions.editJobsFor', { email: row.email })}
          onClick={() => onOpenDialog({ kind: 'jobs', id: row.id })}
        >
          {t('actions.editJobs')}
        </Button>
      )}
      {!row.self && (
        <Button
          size="compact"
          aria-label={t('actions.removeFor', { email: row.email })}
          onClick={() => onOpenDialog({ kind: 'remove', id: row.id })}
        >
          {t('actions.remove')}
        </Button>
      )}
    </div>
  );
}

/**
 * Members and open invitations (AIV-P1-003, re-ported to the Settings artboard in AIV-P1-108): each row's member, role
 * ("Hiring owner · invited"), the jobs they can see ("All jobs", or the job and client names), and "Edit". Edit opens
 * the row's changes: the member's role, a hiring owner's or interviewer's jobs, removing the member; or revoking the
 * invitation, and for one sent by link "Make a new link" (AIV-P1-205).
 */
export function MembersTable(props: MembersTableProps) {
  const { rows, jobs, clients, action, state, pending, dialog, onOpenDialog, onCloseDialog, link } = props;
  const t = useTranslations('members');
  const open = dialog && rows.find((r) => r.id === dialog.id);
  // Edit can hand over to the Jobs or Remove dialog, which has no trigger: focus goes back to the row's Edit button, or
  // stays put if the row is gone.
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = (event: Event) => {
    if (!opener.current?.isConnected) return;
    event.preventDefault();
    opener.current.focus();
  };
  const columns = cells.map((column) => ({ ...column, header: t(`table.${column.id}`) }));
  const withEdit = rows.map((row) => ({
    ...row,
    edit: (
      <Button
        variant="ghost"
        size="compact"
        aria-label={t('actions.editFor', { email: row.email })}
        onClick={(event) => {
          opener.current = event.currentTarget;
          onOpenDialog({ kind: 'edit', id: row.id });
        }}
      >
        {t('actions.edit')}
      </Button>
    ),
  }));
  const error = state.error && (
    <p role="alert" className="text-body text-err-text">
      {t(`errors.${state.error}`)}
    </p>
  );
  return (
    <div className="flex flex-col gap-3">
      {!dialog && error}
      {link && <InviteLinkPanel {...link} />}
      <DataTable
        caption={t('table.caption')}
        columns={columns}
        rows={withEdit}
        getRowId={(row) => row.id}
        emptyMessage={t('table.empty')}
      />
      {open && dialog.kind === 'edit' && (
        <Dialog
          open
          onOpenChange={(next) => !next && onCloseDialog()}
          onCloseAutoFocus={returnFocus}
          closeLabel={t('actions.close')}
          title={t('editDialog.title', { email: open.email })}
        >
          <div className="flex flex-col gap-4 pb-4">
            {error}
            <ActionsCell row={open} action={action} pending={pending} onOpenDialog={onOpenDialog} />
          </div>
        </Dialog>
      )}
      {open && dialog.kind !== 'edit' && (
        <Dialog
          open
          onOpenChange={(next) => !next && onCloseDialog()}
          onCloseAutoFocus={returnFocus}
          closeLabel={t('actions.close')}
          title={t(dialog.kind === 'jobs' ? 'jobsDialog.title' : 'removeDialog.title', { email: open.email })}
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
                {t(dialog.kind === 'jobs' ? 'jobsDialog.save' : 'removeDialog.confirm')}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </div>
  );
}
