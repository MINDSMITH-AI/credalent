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
    role: 'interviewer',
    title: null,
    access: ['Senior AI Engineer'],
    status: 'invited',
    channel: 'link',
  },
];

function Table({ dialog = null, onOpenDialog = vi.fn() }: { dialog?: MemberDialog | null; onOpenDialog?: () => void }) {
  return (
    <IntlProvider {...intl}>
      <MembersTable
        rows={ROWS}
        jobs={[]}
        clients={null}
        action={vi.fn()}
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

describe('Members and roles: the table', () => {
  it('has the artboard columns, and each row its member, role with any invitation state, and jobs', () => {
    render(<Table />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Member',
      'Role',
      'Jobs they can see',
      'Edit',
    ]);
    expect(cells('layla.haddad@example.com')).toEqual([
      'Layla Haddadlayla.haddad@example.com',
      'Workspace admin',
      'All jobs',
      'Edit',
    ]);
    expect(cells('head.of.engineering@example.com').slice(1, 3)).toEqual([
      'Hiring owner',
      'Senior AI Engineer, Staff Backend Engineer',
    ]);
    expect(cells('cpo.payments@example.com')[1]).toBe('Hiring owner · invited');
    expect(cells('daniel.reyes@example.com')[1]).toBe('Interviewer · link copied, not emailed');
  });

  it('Edit opens the row’s changes', async () => {
    const onOpenDialog = vi.fn();
    render(<Table onOpenDialog={onOpenDialog} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit cpo.payments@example.com' }));
    expect(onOpenDialog).toHaveBeenCalledWith({ kind: 'edit', id: 'i1' });
  });

  it("the Edit dialog holds a member's role, jobs and remove, and an invitation's revoke and new link", () => {
    const { unmount } = render(<Table dialog={{ kind: 'edit', id: 'u2' }} />);
    const member = screen.getByRole('dialog', { name: 'Edit head.of.engineering@example.com' });
    expect(within(member).getByLabelText('Role for head.of.engineering@example.com')).toBeTruthy();
    expect(within(member).getByRole('button', { name: 'Edit jobs for head.of.engineering@example.com' })).toBeTruthy();
    expect(within(member).getByRole('button', { name: 'Remove head.of.engineering@example.com' })).toBeTruthy();
    unmount();
    render(<Table dialog={{ kind: 'edit', id: 'i2' }} />);
    const invitation = screen.getByRole('dialog', { name: 'Edit daniel.reyes@example.com' });
    expect(
      within(invitation).getByRole('button', { name: 'Revoke the invitation for daniel.reyes@example.com' }),
    ).toBeTruthy();
    expect(
      within(invitation).getByRole('button', { name: 'Make a new link for daniel.reyes@example.com' }),
    ).toBeTruthy();
  });
});
