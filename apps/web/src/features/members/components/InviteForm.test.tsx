// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { Dialog } from '@credalent/ui';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { listedOptions } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initialInviteState } from '../domain/members.ts';
import { InviteForm } from './InviteForm.tsx';

// AIV-P1-205: the invite form with outbound email on and off, and the single-use link panel. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const URL = 'https://credalent.example/invite?token=0190d4a2-0000-7000-8000-000000000001.secret';
// The form's `role` is a workspace role, not an ARIA one: passed in a spread so jsx-a11y does not read it as ARIA.
const workspaceRole = { role: 'hiring_owner' } as const;
const renderForm = (
  outbound: boolean,
  link: Parameters<typeof InviteForm>[0]['link'] = null,
  action = vi.fn(),
  state: Parameters<typeof InviteForm>[0]['state'] = initialInviteState,
  extra: Partial<Parameters<typeof InviteForm>[0]> = {},
) =>
  render(
    <IntlProvider {...intl}>
      {/* The form lives in its dialog: its Cancel is the dialog's close. */}
      <Dialog open title="Invite member" closeLabel="Close">
        <InviteForm
          action={action}
          state={state}
          pending={false}
          {...workspaceRole}
          onRoleChange={vi.fn()}
          showPicker={false}
          jobs={[]}
          clients={null}
          outbound={outbound}
          link={link}
          {...extra}
        />
      </Dialog>
    </IntlProvider>,
  );

describe('Scenario: The invitation form is shown with outbound off', () => {
  it('offers one primary button, "Create invitation link", and no "invitations are off" line', () => {
    renderForm(false);
    expect(screen.getByRole('button', { name: 'Create invitation link' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send invitation' })).toBeNull();
    expect(screen.queryByText(/Invitations are off/)).toBeNull();
  });

  it('with outbound on it still reads "Send invitation"', () => {
    renderForm(true);
    expect(screen.getByRole('button', { name: 'Send invitation' })).toBeTruthy();
  });
});

describe('Scenario: Creating an invitation shows a single-use link once', () => {
  it('shows the link with Copy, focused, and says Credalent did not email it', async () => {
    const onCopy = vi.fn();
    renderForm(false, {
      email: 'hassan@example.com',
      expiresAt: '2026-12-07T09:00:00Z',
      url: URL,
      copied: 'copied',
      onCopy,
    });
    const field = screen.getByLabelText('Invitation link');
    expect((field as HTMLInputElement).value).toBe(URL);
    expect(document.activeElement).toBe(field);
    expect(
      screen.getByText(
        /^Shown once\. Send it to hassan@example\.com yourself\. Credalent has not emailed it\. It expires on /,
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(onCopy).toHaveBeenCalledOnce();
    expect(screen.getByText('Link copied.')).toBeTruthy();
  });
});

describe('Scenario: A malformed address is refused in the form', () => {
  it('says so under the field and does not submit', async () => {
    const action = vi.fn();
    renderForm(true, null, action);
    const email = screen.getByLabelText('Email');
    await userEvent.type(email, 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter an email address.');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(email);
    expect(action).not.toHaveBeenCalled();
  });
});

describe('Scenario: A hiring owner or interviewer needs at least one job', () => {
  it('says to choose the jobs', () => {
    renderForm(true, null, vi.fn(), { error: 'jobsRequired', invited: null, values: initialInviteState.values });
    expect(screen.getByRole('alert').textContent).toBe('Choose the jobs this person works on.');
  });
});

describe('Scenario: The form works from the keyboard', () => {
  it('Tab reaches the fields in order, then Cancel and the primary, and Enter sends', async () => {
    const action = vi.fn();
    renderForm(true, null, action);
    screen.getByLabelText('Email').focus();
    await userEvent.keyboard('nadia@example.com');
    for (const next of [/^Name/, /^Role/, /^Job title/]) {
      await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByLabelText(next));
    }
    for (const name of ['Cancel', 'Send invitation']) {
      await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByRole('button', { name }));
    }
    await userEvent.keyboard('{Enter}');
    expect(action).toHaveBeenCalledOnce();
  });
});

const paying = { role: 'recruiter' } as const;
const at = (used: number) => ({ places: { used, limit: 10 } });

// AIV-P2-207 (ADR-029 point 12): the places line under the role, for a free and a paying role.
describe('Scenario: At the limit, free roles still join', () => {
  it('a hiring owner or interviewer is free, at the limit too, and can be invited', () => {
    renderForm(true, null, vi.fn(), initialInviteState, at(10));
    expect(screen.getByText('Free, no place used.')).toBeTruthy();
    expect(screen.getByText('Hiring owners and interviewers are always free.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send invitation' })).toHaveProperty('disabled', false);
  });

  it('an admin or recruiter uses a place: the count after this invitation', () => {
    renderForm(true, null, vi.fn(), initialInviteState, { ...paying, ...at(4) });
    expect(screen.getByText('5 of 10 places after this.')).toBeTruthy();
    expect(screen.getByText('Admins and recruiters use a place.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send invitation' })).toHaveProperty('disabled', false);
  });

  it('with no place left a paying role cannot be sent, and the form says what to do', () => {
    renderForm(true, null, vi.fn(), initialInviteState, { ...paying, ...at(10) });
    expect(screen.getByText('Not enough places.')).toBeTruthy();
    expect(screen.getByText('Remove someone, or ask us for more.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send invitation' })).toHaveProperty('disabled', true);
  });

  it('where nothing is limited (the pilot) the form says nothing about places', () => {
    renderForm(true, null, vi.fn(), initialInviteState, paying);
    expect(screen.queryByText(/place/)).toBeNull();
  });

  it('nobody can be invited as the owner', async () => {
    renderForm(true);
    expect(await listedOptions(userEvent.setup(), screen.getByRole('combobox', { name: 'Role' }))).toEqual([
      'Workspace admin',
      'Recruiter',
      'Hiring owner',
      'Interviewer',
    ]);
  });
});
