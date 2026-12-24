/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RoleRequestResult } from '../domain/roleRequest.ts';
import { RoleRequestDialog, type RoleRequestLabels } from './RoleRequestDialog.tsx';

// AIV-P5-014: what the visitor reads after each outcome. The copy is en.json's.
const labels: RoleRequestLabels = {
  button: 'Tell us the role you need',
  title: 'Tell us the role you need',
  description: 'We read every request.',
  close: 'Close',
  name: 'Your name',
  email: 'Work email',
  role: 'Job',
  rolePlaceholder: 'For example, Actuarial analyst',
  note: 'Anything we should know',
  optional: 'Optional',
  honeypot: 'Leave this empty',
  send: 'Send',
  sent: 'Thanks. We will reply within two working days.',
  limited: 'Too many requests. Try again later.',
  failed: 'That did not send. Try again in a moment.',
  errors: {
    name: 'Enter your name.',
    email: 'Enter a valid email address.',
    role: 'Enter the role you need.',
    note: 'Keep the note to 2,000 characters.',
  },
};
const dialog = (result: RoleRequestResult | null) => (
  <RoleRequestDialog labels={labels} open onOpenChange={() => {}} result={result} pending={false} onSubmit={() => {}} />
);
const open = (result: RoleRequestResult | null) => render(dialog(result));

afterEach(cleanup);

describe('Feature: Request a new role family from the website (dialog)', () => {
  it('Scenario: Abuse: the 6th request in an hour reads "Too many requests. Try again later." as an alert, form kept', () => {
    open({ status: 'limited' });
    expect(screen.getByRole('alert').textContent).toBe('Too many requests. Try again later.');
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('a failed send says so as an alert', () => {
    open({ status: 'failed' });
    expect(screen.getByRole('alert').textContent).toBe('That did not send. Try again in a moment.');
  });

  it('Scenario: Validation: a field at fault is marked invalid and names its message, and what was typed stays', () => {
    const view = open(null);
    fireEvent.change(screen.getByLabelText('Job'), { target: { value: 'Actuarial analyst' } });
    view.rerender(dialog({ status: 'invalid', fields: ['email'] }));
    expect(screen.getByLabelText<HTMLInputElement>('Job').value).toBe('Actuarial analyst');
    const email = screen.getByLabelText('Work email');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(String(email.getAttribute('aria-describedby')))?.textContent).toBe(
      'Enter a valid email address.',
    );
  });

  it('Scenario: Requesting a role family: the thanks replaces the form and takes focus', () => {
    // Sent from the open form, as in the browser: the dialog's own first focus has already happened.
    open(null).rerender(dialog({ status: 'sent' }));
    const thanks = screen.getByText('Thanks. We will reply within two working days.');
    expect(document.activeElement).toBe(thanks);
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });
});
