// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewWorkspaceClient } from './NewWorkspaceClient.tsx';

// AIV-P5-056: the "Create workspace" dialog with its controller. Synthetic cast only.
const actions = vi.hoisted(() => ({ preview: vi.fn(), create: vi.fn() }));
vi.mock('@/features/ops/services/createWorkspace.ts', () => ({
  previewNewWorkspace: actions.preview,
  createNewWorkspace: actions.create,
}));

const open = async () => {
  const user = userEvent.setup();
  render(
    <IntlProvider {...intl}>
      <NewWorkspaceClient header={{ title: 'Workspaces' }} />
    </IntlProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Create workspace' }));
  return user;
};
const fill = async (user: ReturnType<typeof userEvent.setup>, name: string, email: string) => {
  if (name) await user.type(screen.getByLabelText('Workspace name'), name);
  await user.type(screen.getByLabelText('Workspace admin’s email'), email);
};
const SUMMARY =
  'Create Trial Agency (example), a 14-day trial with 3 seats, data stored in the United Arab Emirates. An invitation goes to omar.agency@example.com.';

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  actions.preview.mockResolvedValue({ taken: false });
  actions.create.mockResolvedValue({ ok: true, link: null, emailed: true });
});

describe('Feature: Create a workspace from the console', () => {
  it('states the plan, shows no price, previews, and creates once', async () => {
    const user = await open();
    expect(screen.getByText('Trial')).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/AED|price/i);
    await fill(user, 'Trial Agency (example)', 'omar.agency@example.com');
    await user.click(screen.getByRole('radio', { name: 'Agency' }));
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText(SUMMARY)).toBeTruthy();
    expect(actions.create).not.toHaveBeenCalled();

    // Two presses of their own, before the answer: a double click's second never gets this far (AIV-P1-767).
    const sendButton = screen.getByRole('button', { name: 'Create workspace' });
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);
    expect(actions.create).toHaveBeenCalledTimes(1);
    expect(actions.create.mock.calls[0]?.[0]).toMatchObject({ type: 'agency', name: 'Trial Agency (example)' });
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Trial Agency (example) is created.');
    // AIV-P2-237: under the header, not squeezed in beside the button.
    expect(notice.closest('[data-page-actions]')).toBeNull();
  });

  // AIV-P1-767: the name check answers at once here, before the second click.
  // SAFETY: mutation check: the card took a double click's second press -> this test failed (created)
  it('a double click on "Preview" shows the summary and creates nothing', async () => {
    const user = await open();
    await fill(user, 'Trial Agency (example)', 'omar.agency@example.com');
    await user.dblClick(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText(SUMMARY)).toBeTruthy();
    expect(actions.create).not.toHaveBeenCalled();
  });

  it('"Back to edit" keeps what was typed and creates nothing', async () => {
    const user = await open();
    await fill(user, 'Trial Agency (example)', 'omar.agency@example.com');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.click(await screen.findByRole('button', { name: 'Back to edit' }));
    expect(screen.getByLabelText('Workspace name')).toHaveProperty('value', 'Trial Agency (example)');
    expect(actions.create).not.toHaveBeenCalled();
  });

  it('shows the invitation link once where email is off', async () => {
    actions.create.mockResolvedValue({
      ok: true,
      link: 'https://app.credalent.example/invite?token=synthetic',
      emailed: false,
    });
    const user = await open();
    await fill(user, 'Trial Agency (example)', 'omar.agency@example.com');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.click(await screen.findByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('https://app.credalent.example/invite?token=synthetic')).toBeTruthy();
  });

  it('a preview or a create that fails says so, and can be tried again', async () => {
    actions.preview.mockRejectedValueOnce(new Error('network'));
    actions.create.mockRejectedValueOnce(new Error('network'));
    const user = await open();
    await fill(user, 'Trial Agency (example)', 'omar.agency@example.com');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect((await screen.findByRole('alert')).textContent).toContain('the workspace is created once');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.click(await screen.findByRole('button', { name: 'Create workspace' }));
    expect((await screen.findByRole('alert')).textContent).toContain('the workspace is created once');
    expect(screen.getByRole('button', { name: 'Create workspace' })).toBeTruthy();
  });

  it.each([
    ['', 'omar.agency@example.com', 'Enter the workspace name.'],
    ['Trial Agency (example)', 'not-an-email', 'Enter the admin’s email address.'],
  ])('Scenario Outline: "%s" and "%s" show "%s" and preview nothing', async (name, email, message) => {
    const user = await open();
    await fill(user, name, email);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(actions.preview).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Back to edit' })).toBeNull();
  });

  it('says a taken name is taken', async () => {
    actions.preview.mockResolvedValue({ taken: true });
    const user = await open();
    await fill(user, 'Gulf Talent Partners', 'omar.agency@example.com');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect((await screen.findByRole('alert')).textContent).toContain('A workspace with this name already exists.');
    expect(actions.create).not.toHaveBeenCalled();
  });
});
