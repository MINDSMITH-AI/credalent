// @vitest-environment jsdom
import { buttonClassName } from '@credalent/ui';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from './SignInForm.tsx';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
afterEach(cleanup);

const proof = {
  name: 'Hessa',
  role: 'QA',
  backed: 72,
  upTo: 85,
  ringLabel: 'r',
  unit: 'backed',
  upToLine: 'u',
  unavailable: 'n',
  evidence: 'e',
};
const labels = {
  wordmark: 'Credalent',
  panelLabel: 'Why',
  headline: 'H',
  panelLead: 'L',
  proof,
  points: ['p'],
  title: 'Welcome back',
  email: 'Email',
  lead: 'Lead',
  passwordNote: 'Note',
  remember: 'Keep me signed in',
  signIn: 'Continue with email',
  errorLead: 'Not signed in.',
  google: 'Continue with Google',
  newHere: 'New here?',
  createWorkspace: 'Create a workspace',
  home: 'Back to home',
};

describe('SignInForm (AIV-P1-531)', () => {
  it('asks for the email first and posts it with the primary button; Google skips the email check', () => {
    render(
      <SignInForm
        action={async () => undefined}
        next="/app"
        error={null}
        labels={labels}
        google
        candidateNotice={null}
      />,
    );
    const email = screen.getByLabelText('Email');
    expect(email).toMatchObject({ type: 'email', name: 'email', required: true });
    expect(screen.getByRole('button', { name: 'Continue with email' })).toMatchObject({
      name: 'method',
      value: 'password',
    });
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toHaveProperty('formNoValidate', true);
  });

  it('offers the way back to the website in words, not only the logo', () => {
    render(<SignInForm action={vi.fn()} next="/app" error={null} labels={labels} google candidateNotice={null} />);
    expect(screen.getByRole('link', { name: 'Back to home' }).getAttribute('href')).toBe('/');
  });

  it('makes Google the primary, first button when Settings asks for a second factor', () => {
    render(
      <SignInForm
        action={async () => undefined}
        next="/app/settings"
        error="Settings needs a second factor."
        labels={{ ...labels, errorLead: 'One more step.' }}
        google
        stepUp
        candidateNotice={null}
      />,
    );
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('value'));
    expect(names.slice(0, 2)).toEqual(['google', 'password']);
    expect(screen.getByRole('button', { name: 'Continue with Google' }).className).toContain(
      buttonClassName('primary', 'large'),
    );
    expect(screen.getByRole('button', { name: 'Continue with email' }).className).toContain(
      buttonClassName('secondary', 'large'),
    );
    expect(screen.getByText('One more step.')).toBeTruthy();
    expect(screen.queryByText('Not signed in.')).toBeNull();
  });

  it('works from the keyboard: the way home, the email, the choice, then the two ways in and sign-up', async () => {
    render(<SignInForm action={vi.fn()} next="/app" error={null} labels={labels} google candidateNotice={null} />);
    const user = userEvent.setup();
    for (const control of [
      screen.getByRole('link', { name: 'Credalent' }),
      screen.getByRole('link', { name: 'Back to home' }),
      screen.getByRole('textbox', { name: 'Email' }),
      screen.getByRole('checkbox', { name: 'Keep me signed in' }),
      screen.getByRole('button', { name: 'Continue with email' }),
      screen.getByRole('button', { name: 'Continue with Google' }),
      screen.getByRole('link', { name: 'Create a workspace' }),
    ]) {
      await user.tab();
      expect(document.activeElement).toBe(control);
    }
  });
});
