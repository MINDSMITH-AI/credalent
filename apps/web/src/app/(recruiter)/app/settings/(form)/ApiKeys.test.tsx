// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiKeyRow } from '@/features/settings/domain/apiKeys.ts';
import { useApiKeysController } from '@/features/settings/hooks/useApiKeysController.ts';
import { ApiKeysSection } from '@/features/settings/components/ApiKeysSection.tsx';

// AIV-P2-171: the "API keys" row with its controller; the server actions and the clipboard are faked.
vi.mock('@/features/settings/services/apiKeys.ts', () => ({}));

afterEach(cleanup);

const careers: ApiKeyRow = {
  id: 'key-1',
  name: 'Careers ATS',
  createdBy: 'Omar Agency',
  createdOn: '23 December 2026',
  lastUsedOn: null,
};
const services = () => ({
  createApiKey: vi.fn().mockResolvedValue('synthetic-key-value'),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  copyText: vi.fn().mockResolvedValue(undefined),
});

function Row({ rows, canEdit, fake }: { rows: ApiKeyRow[]; canEdit: boolean; fake: ReturnType<typeof services> }) {
  return <ApiKeysSection view={useApiKeysController(fake)} rows={rows} canEdit={canEdit} />;
}
async function show({ rows = [] as ApiKeyRow[], canEdit = true, fake = services() } = {}) {
  const intl = await intlConfig('en', 'Asia/Dubai');
  render(
    <IntlProvider {...intl}>
      <Row rows={rows} canEdit={canEdit} fake={fake} />
    </IntlProvider>,
  );
  return { user: userEvent.setup(), fake };
}
// Colour contrast needs a real browser.
const violations = async () =>
  (await axe.run(document.body, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
    .violations;

describe('API keys row', () => {
  it('says "No API keys yet." and passes axe', async () => {
    await show();
    expect(screen.getByText('No API keys yet.')).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it('creates by keyboard, shows the key once with Copy, and forgets it on close', async () => {
    const { user, fake } = await show();
    const open = screen.getByRole('button', { name: 'Create key' });
    open.focus();
    await user.keyboard('{Enter}');
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Careers ATS{Enter}');
    expect(fake.createApiKey).toHaveBeenCalledExactlyOnceWith({ name: 'Careers ATS' });
    const key = await screen.findByRole('textbox', { name: 'API key' });
    expect((key as HTMLInputElement).value).toBe('synthetic-key-value');
    expect(document.activeElement).toBe(key);
    expect(screen.getByText('You will not see this key again.')).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(fake.copyText).toHaveBeenCalledWith('synthetic-key-value');
    expect(await screen.findByText('Copied.')).toBeTruthy();
    // SAFETY: mutation check: focused the key from an inline ref, re-run on every render -> this failed
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copy' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.body.innerHTML).not.toContain('synthetic-key-value');
    await waitFor(() => expect(document.activeElement).toBe(open));
    await user.click(open);
    expect(screen.queryByRole('textbox', { name: 'API key' })).toBeNull();
  });

  it('a name of spaces asks for one and creates nothing', async () => {
    const { user, fake } = await show();
    await user.click(screen.getByRole('button', { name: 'Create key' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), '   {Enter}');
    expect(screen.getByText('Enter a name.')).toBeTruthy();
    expect(fake.createApiKey).not.toHaveBeenCalled();
  });

  it('says "Could not create the key." when creating fails, and shows no key', async () => {
    const fake = services();
    fake.createApiKey.mockRejectedValue(new Error('down'));
    const { user } = await show({ fake });
    await user.click(screen.getByRole('button', { name: 'Create key' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Careers ATS{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('Could not create the key.');
    expect(screen.queryByRole('textbox', { name: 'API key' })).toBeNull();
  });

  it('lists name, creator, dates and Revoke; revoking waits for the preview to be confirmed', async () => {
    const { user, fake } = await show({ rows: [careers] });
    expect(screen.getByText('Careers ATS')).toBeTruthy();
    expect(screen.getByText('Created by Omar Agency on 23 December 2026 · Not used yet')).toBeTruthy();
    const revoke = screen.getByRole('button', { name: 'Revoke Careers ATS' });
    await user.click(revoke);
    expect(screen.getByRole('dialog', { name: 'Preview: revoke Careers ATS' })).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.keyboard('{Escape}');
    expect(fake.revokeApiKey).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(revoke));
    await user.click(revoke);
    await user.click(screen.getByRole('button', { name: 'Revoke key' }));
    expect(fake.revokeApiKey).toHaveBeenCalledExactlyOnceWith({ keyId: 'key-1' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Create key' })));
  });

  it('a recruiter sees the list with no create or revoke button', async () => {
    await show({ rows: [careers], canEdit: false });
    expect(screen.getByText('Careers ATS')).toBeTruthy();
    expect(screen.getByText('Only an admin can create or revoke keys.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
