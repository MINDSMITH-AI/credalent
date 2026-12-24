// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateWorkspace } from './CreateWorkspace.tsx';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/features/workspace-signup/services/createWorkspace.ts', () => ({ createWorkspace: create }));
afterEach(cleanup);

const labels = {
  company: 'Company',
  optional: '(optional)',
  companyHint: 'hint',
  hiringFocus: 'What do you hire for most?',
  choose: 'Choose',
  submit: 'Create workspace',
  failed: 'We could not create your workspace. Try again.',
  hiringFocusOther: 'Tell us what you hire for',
  hiringFocusOtherTooLong: 'At most 200 characters.',
};
const focusOptions = [
  { value: 'sales', label: 'Sales' },
  { value: 'other', label: 'Something else' },
];
const Page = () => <CreateWorkspace company="" focusOptions={focusOptions} labels={labels} />;
const pick = (value: string) =>
  chooseOption(userEvent, screen.getByRole('combobox', { name: /What do you hire for most/ }), value);
const other = () => screen.queryByRole<HTMLInputElement>('textbox', { name: /Tell us what you hire for/ });
const send = () => userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));

// AIV-P1-060 "Say what else I hire for".
describe('CreateWorkspace: "Something else"', () => {
  // SAFETY: mutation check: removed the preventDefault in the controller's onSubmit -> this test failed (create was called)
  it('shows its field only then, and sends nothing while the text is over 200 characters', async () => {
    create.mockReset();
    render(<Page />);
    expect(other()).toBeNull();
    await pick('other');
    await pick('sales');
    expect(other()).toBeNull();
    await pick('other');
    await userEvent.click(other() as HTMLInputElement);
    await userEvent.paste('x'.repeat(201));
    expect(screen.getByRole('alert').textContent).toBe('At most 200 characters.');
    await send();
    expect(create).not.toHaveBeenCalled();
  });

  it('a failed create says so and keeps the choice and the text', async () => {
    create.mockReset().mockResolvedValue({ error: 'failed', values: { company: '' } });
    render(<Page />);
    await pick('other');
    await userEvent.type(other() as HTMLInputElement, 'Clinical research coordinators');
    await send();
    expect((await screen.findByRole('alert')).textContent).toBe('We could not create your workspace. Try again.');
    expect(create).toHaveBeenCalledOnce();
    expect(other()?.value).toBe('Clinical research coordinators');
  });
});
