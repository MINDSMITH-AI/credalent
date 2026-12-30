// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportPreviewResult, ImportResult } from '@/features/ops/domain/catalogueImport.ts';
import { ImportClient } from './ImportClient.tsx';

// AIV-P1-567: the import and export page's states. Synthetic catalogue text only.
const preview = vi.fn<(form: FormData) => Promise<ImportPreviewResult>>();
const confirm = vi.fn<(form: FormData) => Promise<ImportResult>>();
vi.mock('@/features/ops/services/catalogueImport.ts', () => ({
  previewImportAction: (form: FormData) => preview(form),
  confirmImportAction: (form: FormData) => confirm(form),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  preview.mockReset();
  confirm.mockReset();
  preview.mockResolvedValue({
    ok: true,
    version: 14,
    changes: [
      { group: 'families', kind: 'added', id: 'release_management', name: 'Release management', fields: [] },
      { group: 'skills', kind: 'retired', id: 'legacy_etl', name: 'Legacy ETL', fields: [] },
    ],
  });
  confirm.mockResolvedValue({ ok: true, version: 15, counts: { added: 1, edited: 0, retired: 1 } });
});
afterEach(cleanup);

const FILE = new File(['{}'], 'catalogue.json', { type: 'application/json' });
const show = () =>
  render(
    <IntlProvider {...intl}>
      <ImportClient version={14} />
    </IntlProvider>,
  );
const choose = async () => {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('the file picker has a file input');
  await userEvent.upload(input, FILE);
};

describe('Feature: Import and export the platform catalogue', () => {
  it('Scenario: States of the import screen: empty says what a catalogue file is; export offers each scope', () => {
    show();
    expect(screen.getByText(/A catalogue file is a JSON file exported from master data/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    expect(screen.getByText(/Download the published catalogue, version 14,/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Whole catalogue' }).getAttribute('href')).toBe(
      '/ops/master-data/export?scope=all',
    );
    expect(screen.getByRole('link', { name: 'Job types' }).getAttribute('href')).toBe(
      '/ops/master-data/export?scope=jobTypes',
    );
    // AIV-P1-770: countries replace regions, so there is no choice for them.
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).not.toContain(
      '/ops/master-data/export?scope=regions',
    );
  });

  it('Scenario: Import is previewed, then confirmed with a reason: one primary button, the counts, the result', async () => {
    const { container } = show();
    await choose();
    expect(await screen.findByText('Against version 14: 1 added, 0 changed, 1 archived.')).toBeTruthy();
    // The page's main state: the preview, with the reason field and the one primary button.
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    expect(screen.getByRole('heading', { name: 'Job families' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Skills' })).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();

    // A reason is asked for before anything is sent.
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Give a reason of 10 to 500 characters.')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();

    await userEvent.type(screen.getByRole('textbox', { name: 'Reason for this version' }), 'Sync from test');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    const sent = confirm.mock.calls[0]?.[0];
    const file = sent?.get('file');
    expect([sent?.get('reason'), sent?.get('version'), file instanceof File && file.name]).toEqual([
      'Sync from test',
      '14',
      'catalogue.json',
    ]);
    expect(await screen.findByText('Imported as version 15: 1 added, 0 changed, 1 archived.')).toBeTruthy();
  });

  it('Scenario: Leaving the preview changes nothing: Cancel forgets the file and sends nothing', async () => {
    show();
    await choose();
    await screen.findByRole('button', { name: 'Import' });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText(/A catalogue file is a JSON file exported from master data/)).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('a file the server cannot read, or that is not a catalogue file, says how to fix it', async () => {
    preview.mockResolvedValueOnce({ ok: false, error: 'notCatalogue' });
    show();
    await choose();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This is not a catalogue file. Export a file from master data and try again.',
    );
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  });

  it('a catalogue file with one bad entry names the group, the entry and the field', async () => {
    preview.mockResolvedValueOnce({ ok: false, error: 'invalid', group: 'families', number: 2, field: 'label' });
    show();
    await choose();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nothing was read: in Job families, entry 2, the “label” field is missing or wrong. Correct the file, or export it from master data again.',
    );
  });

  it('a field the editor will not take is named, without validator text', async () => {
    preview.mockResolvedValueOnce({
      ok: false,
      error: 'refused',
      group: 'skills',
      entry: 'python',
      code: 'invalid',
      detail: 'description',
    });
    show();
    await choose();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nothing was imported. python in Skills: The “description” field is not accepted.',
    );
  });

  it('a definition a rule refused is named with the rule, and the preview stays for another try', async () => {
    confirm.mockResolvedValueOnce({
      ok: false,
      error: 'refused',
      group: 'skills',
      entry: 'python',
      code: 'link_target',
      detail: 'links',
    });
    show();
    await choose();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Reason for this version' }), 'Sync from test');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nothing was imported. python in Skills: Link to a competency master data holds that is not archived.',
    );
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
  });

  it('a refusal that names an entry in the way shows its name', async () => {
    preview.mockResolvedValueOnce({
      ok: false,
      error: 'refused',
      group: 'skills',
      entry: 'python',
      code: 'live_duplicate',
      detail: null,
      blockedBy: 'Python scripting',
    });
    show();
    await choose();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The live skill “Python scripting” reads the same.',
    );
  });

  it('a file that changes nothing says so and offers no Import', async () => {
    preview.mockResolvedValueOnce({ ok: true, version: 14, changes: [] });
    show();
    await choose();
    expect(await screen.findByText(/This file changes nothing/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  });
});
