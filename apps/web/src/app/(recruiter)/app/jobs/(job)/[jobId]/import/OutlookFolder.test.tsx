// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { JobOutlookView } from '@/features/outlook';
import * as actions from '@/features/outlook/services/linkFolder.ts';
import { OutlookFolderClient } from './OutlookFolderClient.tsx';

// AIV-P2-174: the job's "Outlook folder" card, with its server actions faked. Synthetic values only.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/outlook/services/linkFolder.ts', () => ({
  listOutlookFolders: vi.fn(),
  previewOutlookFolder: vi.fn(),
  linkOutlookFolder: vi.fn(),
  unlinkOutlookFolder: vi.fn(),
}));

const intl = await intlConfig('en', 'Asia/Dubai');
const show = (view: JobOutlookView) =>
  render(
    <IntlProvider {...intl}>
      <OutlookFolderClient view={view} jobId="job-1" jobTitle="Staff Backend Engineer" />
    </IntlProvider>,
  );
const accessible = async (container: Element) =>
  expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
const linked = (over: Partial<NonNullable<JobOutlookView['link']>> = {}): JobOutlookView => ({
  connection: 'connected',
  link: {
    folderName: 'Applications',
    mine: true,
    importing: false,
    processed: 3,
    total: 3,
    added: 2,
    listed: 1,
    problem: null,
    lastChecked: '30 Dec 2026, 09:00',
    ...over,
  },
});

beforeEach(() => {
  vi.mocked(actions.listOutlookFolders).mockResolvedValue({ folders: [{ id: 'f1', path: 'Inbox / Applications' }] });
  vi.mocked(actions.previewOutlookFolder).mockResolvedValue({ emails: 42, dailyCap: 100 });
  vi.mocked(actions.linkOutlookFolder).mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const openPicker = () => userEvent.click(screen.getByRole('button', { name: 'Link a folder' }));
const choose = async () => {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Folder' }));
  await userEvent.click(screen.getByRole('option', { name: 'Inbox / Applications' }));
};

it('Preview before import: the count and the confirmation, and nothing is linked until both', async () => {
  const { container } = show({ connection: 'connected', link: null });
  await accessible(container);
  await openPicker();
  await choose();
  expect(await screen.findByText('42 emails with attachments')).toBeTruthy();
  const confirm = screen.getByRole('button', { name: 'Import' });
  expect(confirm).toHaveProperty('disabled', true);
  expect(actions.linkOutlookFolder).not.toHaveBeenCalled();
  await accessible(screen.getByRole('dialog'));
  screen.getByRole('checkbox').focus();
  await userEvent.keyboard(' ');
  await userEvent.click(confirm);
  expect(actions.linkOutlookFolder).toHaveBeenCalledWith('job-1', 'f1');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it.each([
  [{ emails: 0, dailyCap: 100 }, 'No emails with attachments in this folder.'],
  [{ emails: 120, dailyCap: 100 }, 'This job takes 100 CVs a day this way. The rest wait under Needs review.'],
  [{ problem: 'unreachable' as const }, 'Could not reach Outlook. Try again.'],
  [{ problem: 'folder_gone' as const }, 'This folder is no longer there.'],
])('States: %o', async (answer, message) => {
  vi.mocked(actions.previewOutlookFolder).mockResolvedValue(answer);
  show({ connection: 'connected', link: null });
  await openPicker();
  await choose();
  expect(await screen.findByText(message)).toBeTruthy();
});

it('not connected: says where to connect, with no button', () => {
  show({ connection: 'none', link: null });
  expect(screen.getByRole('link', { name: 'Connect Outlook in Settings, Integrations.' })).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('a linked folder shows progress and what was added, and stops only after a preview', async () => {
  const { container } = show(linked({ importing: true, processed: 1 }));
  expect(container.textContent).toContain('Importing: 1 of 3 emails read.');
  expect(container.textContent).toContain('2 applications added');
  expect(container.textContent).toContain('1 file under Needs review');
  await accessible(container);
  await userEvent.click(screen.getByRole('button', { name: 'Stop importing' }));
  expect(actions.unlinkOutlookFolder).not.toHaveBeenCalled();
  await userEvent.click(screen.getAllByRole('button', { name: 'Stop importing' }).at(-1) as HTMLElement);
  expect(actions.unlinkOutlookFolder).toHaveBeenCalledWith('job-1');
  // Closed, or it would open again over the next folder that is linked.
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it("a colleague's folder is not named", () => {
  const { container } = show(linked({ mine: false, folderName: null }));
  expect(container.textContent).toContain('A colleague’s folder is linked to this job.');
});

it.each([
  ['folder_gone', 'This folder is no longer there.'],
  ['unreachable', 'Could not reach Outlook. Try again.'],
  ['owner_unavailable', 'Whoever linked this folder can no longer add to this job.'],
] as const)('a read that stopped says why (%s), with an icon', (problem, message) => {
  const { container } = show(linked({ problem }));
  expect(screen.getByRole('alert').textContent).toContain(message);
  expect(container.querySelector('svg')).toBeTruthy();
});

it('Scenario: Sync stops visibly: says new mail is not being imported, with the last successful check', async () => {
  const { container } = show(linked({ problem: 'reconnect' }));
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toContain('New mail is not being imported. Reconnect Outlook.');
  expect(alert.textContent).toContain('Last successful check: 30 Dec 2026, 09:00');
  expect(alert.querySelector('svg')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open Settings, Integrations' })).toBeTruthy();
  await accessible(container);
});

it("the owner's lost connection says it before any read does", () => {
  show({ ...linked(), connection: 'reconnect' });
  expect(screen.getByRole('alert').textContent).toContain('New mail is not being imported.');
});
