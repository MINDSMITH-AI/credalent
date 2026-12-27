// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DeleteAccountModel } from '../domain/deleteAccount.ts';
import { DeleteAccount } from './DeleteAccount.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const onSubmit = vi.fn();
/** The section as the controller drives it, with the dialog and field state held here. */
function Section({ error }: { error: DeleteAccountModel['error'] }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  return (
    <DeleteAccount model={{ open, onOpenChange: setOpen, email, onEmail: setEmail, pending: false, error, onSubmit }} />
  );
}
const show = (error: DeleteAccountModel['error'] = null) =>
  render(
    <IntlProvider {...intl}>
      <Section error={error} />
    </IntlProvider>,
  );

describe('Delete my account and data (AIV-P3-014)', () => {
  it('asks for the email in a dialog with "Cancel" and the confirm button', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete your account and data?' }));
    expect(dialog.getByText('You will be signed out, and this cannot be undone.')).toBeDefined();
    fireEvent.change(dialog.getByLabelText('Type your email to confirm'), {
      target: { value: 'sara.alqahtani@example.com' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Delete my account and data' }));
    expect(onSubmit).toHaveBeenCalledOnce();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a typed email that is not theirs is refused in the dialog, on the field', () => {
    show('mismatch');
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('alert').textContent).toBe('This is not the email you signed in with.');
    const field = dialog.getByLabelText('Type your email to confirm');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe(dialog.getByRole('alert').id);
  });

  it('a deletion that did not finish says so, and can be tried again (AIV-P4-029)', () => {
    show('failed');
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('alert').textContent).toBe(
      'Your account could not be fully deleted yet. Try again to finish it.',
    );
    expect(dialog.getByRole('button', { name: 'Delete my account and data' })).toHaveProperty('disabled', false);
  });

  it('Escape closes the dialog and returns focus to the button that opened it', async () => {
    show();
    const open = screen.getByRole('button', { name: 'Delete my account and data' });
    await userEvent.click(open);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(open);
  });
});
