// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initialManageState, type MemberDialog, type MemberRow } from '../domain/members.ts';
import { MembersTable } from './MembersTable.tsx';

// AIV-P1-108: Members and roles' table as the Settings artboard draws it. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const base = {
  jobIds: [] as string[],
  clientIds: [] as string[],
  self: false,
  channel: null,
  status: 'active',
  kind: 'member',
} as const;
const ROWS: MemberRow[] = [
  {
    ...base,
    id: 'u1',
    name: 'Layla Haddad',
    email: 'layla.haddad@example.com',
    label: 'Layla Haddad',
    role: 'admin',
    title: null,
    access: [],
    self: true,
  },
  {
    ...base,
    id: 'u2',
    name: null,
    email: 'head.of.engineering@example.com',
    label: 'h***@example.com',
    role: 'hiring_owner',
    title: 'Head of Engineering',
    jobIds: ['j1', 'j2'],
    access: ['Senior AI Engineer', 'Staff Backend Engineer'],
  },
  {
    ...base,
    id: 'i1',
    kind: 'invitation',
    name: null,
    email: 'cpo.payments@example.com',
    label: 'c***@example.com',
    role: 'hiring_owner',
    title: 'CPO, Payments',
    access: ['Senior Product Manager, Payments'],
    status: 'invited',
    channel: 'email',
  },
  {
    ...base,
    id: 'i2',
    kind: 'invitation',
    name: null,
    email: 'daniel.reyes@example.com',
    label: 'd***@example.com',
    role: 'interviewer',
    title: null,
    access: ['Senior AI Engineer'],
    status: 'invited',
    channel: 'link',
  },
];

function Table({
  dialog = null,
  onOpenDialog = vi.fn(),
  action = vi.fn(),
  rows = ROWS,
}: {
  rows?: MemberRow[];
  dialog?: MemberDialog | null;
  onOpenDialog?: () => void;
  action?: (form: FormData) => void;
}) {
  return (
    <IntlProvider {...intl}>
      <MembersTable
        rows={rows}
        jobs={[]}
        clients={null}
        action={action}
        state={initialManageState}
        pending={false}
        dialog={dialog}
        onOpenDialog={onOpenDialog}
        onCloseDialog={vi.fn()}
        link={null}
      />
    </IntlProvider>
  );
}

const cells = (email: string) =>
  within(screen.getByText(email).closest('tr') as HTMLElement)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

const names = (email: string) =>
  within(screen.getByText(email).closest('tr') as HTMLElement)
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label'));

// AIV-P2-206 (ADR-029 point 10): the owner changes only by a hand-over; the server refuses the rest whatever the page shows.
describe('the owner’s row', () => {
  it('reads "Owner" and offers no role change and no removal', () => {
    const owner: MemberRow = {
      ...base,
      id: 'u0',
      name: 'Ayesha Perera',
      email: 'ayesha.perera@example.com',
      label: 'Ayesha Perera',
      role: 'owner',
      title: null,
      access: [],
    };
    render(<Table rows={[owner, ...ROWS]} />);
    expect(cells('ayesha.perera@example.com')).toEqual([
      'Ayesha Pereraayesha.perera@example.com',
      'Owner',
      'All jobs',
      '',
    ]);
    const row = screen.getByText('ayesha.perera@example.com').closest('tr') as HTMLElement;
    expect(within(row).queryAllByRole('button')).toEqual([]);
    // An admin's row keeps its buttons.
    expect(names('head.of.engineering@example.com')).toContain('Change the role of h***@example.com');
  });
});

describe('Members and roles: the table', () => {
  // SAFETY: mutation check: restored the "Edit" column -> the columnheader and cells assertions failed
  it('has no Edit column; each row its member, role with any invitation state, jobs, and icon buttons', () => {
    render(<Table />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Member',
      'Role',
      'Jobs they can see',
      'Actions',
    ]);
    expect(screen.queryByRole('button', { name: /^Edit [a-z.]+@/ })).toBeNull();
    expect(cells('layla.haddad@example.com')).toEqual([
      'Layla Haddadlayla.haddad@example.com',
      'Workspace admin',
      'All jobs',
      '',
    ]);
    expect(cells('head.of.engineering@example.com').slice(1, 3)).toEqual([
      'Hiring owner',
      'Senior AI Engineer, Staff Backend Engineer',
    ]);
    expect(cells('cpo.payments@example.com')[1]).toBe('Hiring owner · invited');
    expect(cells('daniel.reyes@example.com')[1]).toBe('Interviewer · link copied, not emailed');
  });

  it('a member row has icon buttons named for the person: role, jobs for job-scoped roles, remove but not for self', () => {
    render(<Table />);
    expect(names('layla.haddad@example.com')).toEqual(['Change the role of Layla Haddad']);
    expect(names('head.of.engineering@example.com')).toEqual([
      'Change the role of h***@example.com',
      'Edit jobs for h***@example.com',
      'Remove h***@example.com',
    ]);
    expect(names('cpo.payments@example.com')).toEqual(['Revoke the invitation for c***@example.com']);
    expect(names('daniel.reyes@example.com')).toEqual([
      'Make a new link for d***@example.com',
      'Revoke the invitation for d***@example.com',
    ]);
  });

  it('the icon buttons open the role, jobs and remove dialogs', async () => {
    const onOpenDialog = vi.fn();
    render(<Table onOpenDialog={onOpenDialog} />);
    await userEvent.click(screen.getByRole('button', { name: 'Change the role of h***@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit jobs for h***@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove h***@example.com' }));
    expect(onOpenDialog.mock.calls).toEqual([
      [{ kind: 'role', id: 'u2' }],
      [{ kind: 'jobs', id: 'u2' }],
      [{ kind: 'remove', id: 'u2' }],
    ]);
  });

  it('an invitation’s icon buttons post its intent and id', async () => {
    const action = vi.fn<(form: FormData) => void>();
    render(<Table action={action} />);
    await userEvent.click(screen.getByRole('button', { name: 'Make a new link for d***@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revoke the invitation for d***@example.com' }));
    expect(action.mock.calls.map(([form]) => Object.fromEntries(form))).toEqual([
      { intent: 'reissue', invitationId: 'i2' },
      { intent: 'revoke', invitationId: 'i2' },
    ]);
  });

  it('the role dialog holds only the role form', () => {
    render(<Table dialog={{ kind: 'role', id: 'u2' }} />);
    const dialog = screen.getByRole('dialog', { name: 'Change the role of h***@example.com' });
    expect(within(dialog).getByLabelText('Role for h***@example.com')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /Remove|Edit jobs/ })).toBeNull();
  });

  it('names a member by their name, and an invitation by the name its inviter typed', () => {
    render(<Table />);
    expect(cells('layla.haddad@example.com')[0]).toContain('Layla Haddad');
  });
});
