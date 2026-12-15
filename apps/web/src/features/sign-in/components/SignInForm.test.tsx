// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
});
