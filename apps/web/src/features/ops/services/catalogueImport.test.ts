import { CATALOGUE_FILE_KIND, CatalogueError, CatalogueImportError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmImportAction, previewImportAction } from './catalogueImport.ts';

// AIV-P1-567: the catalogue import's server actions, called directly. Synthetic operator and catalogue text only.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const REASON = 'Sync from test';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const previewCatalogueImport = vi.fn<(file: unknown) => Promise<{ version: number; changes: unknown[] }>>();
const importCatalogue = vi.fn<(input: unknown) => Promise<{ kind: string }[]>>();
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  previewCatalogueImport: (file: unknown) => previewCatalogueImport(file),
  importCatalogue: (input: unknown) => importCatalogue(input),
}));

const FILE = {
  kind: CATALOGUE_FILE_KIND,
  version: 14,
  scope: 'families',
  families: [{ key: 'release_management', label: 'Release management', state: 'published' }],
};
const form = (content: unknown, fields: Record<string, string> = {}) => {
  const data = new FormData();
  data.set('file', new File([typeof content === 'string' ? content : JSON.stringify(content)], 'catalogue.json'));
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const added = { group: 'families', kind: 'added', id: 'release_management', name: 'Release management', fields: [] };

beforeEach(() => {
  for (const mock of [operator, previewCatalogueImport, importCatalogue, revalidatePath]) mock.mockReset();
  operator.mockResolvedValue({ userId: PIA });
  previewCatalogueImport.mockResolvedValue({ version: 14, changes: [added] });
  importCatalogue.mockResolvedValue([added]);
});

describe('Feature: Import the platform catalogue', () => {
  it('Scenario: Import is previewed before it changes anything', async () => {
    expect(await previewImportAction(form(FILE))).toEqual({ ok: true, version: 14, changes: [added] });
    // The file reaches the module parsed, with nothing the schema does not know.
    expect(previewCatalogueImport).toHaveBeenCalledWith(FILE);
    expect(importCatalogue).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('a file that fails validation is rejected with where and why, and nothing is saved', async () => {
    const broken = { ...FILE, families: [{ key: 'release_management', state: 'published' }] };
    expect(await previewImportAction(form(broken))).toEqual({
      ok: false,
      error: 'invalid',
      group: 'families',
      number: 1,
      field: 'label',
    });
    expect(await previewImportAction(form({ ...FILE, version: 0 }))).toEqual({
      ok: false,
      error: 'invalid',
      group: null,
      number: null,
      field: 'version',
    });
    for (const other of [{ name: 'package', version: '1.0.0' }, [], null, 7])
      expect(await previewImportAction(form(other))).toEqual({ ok: false, error: 'notCatalogue' });
    expect(await previewImportAction(form('not json'))).toEqual({ ok: false, error: 'unreadable' });
    expect(await previewImportAction(new FormData())).toEqual({ ok: false, error: 'unreadable' });
    expect(await confirmImportAction(form(broken, { reason: REASON, version: '14' }))).toMatchObject({
      error: 'invalid',
    });
    expect(previewCatalogueImport).not.toHaveBeenCalled();
    expect(importCatalogue).not.toHaveBeenCalled();
  });

  it('Scenario: Confirming an import saves one new version with the reason', async () => {
    expect(await confirmImportAction(form(FILE, { reason: `  ${REASON} `, version: '14' }))).toEqual({
      ok: true,
      version: 15,
      counts: { added: 1, edited: 0, retired: 0 },
    });
    expect(importCatalogue).toHaveBeenCalledWith({ version: 14, reason: REASON, file: FILE });
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('an import that needs a second person answers that it waits, with no version or counts (AIV-P2-200)', async () => {
    importCatalogue.mockResolvedValueOnce('waiting' as never);
    expect(await confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).toEqual({
      ok: true,
      waiting: true,
    });
  });

  it('asks for a reason of 10 to 500 characters before anything is sent', async () => {
    expect(await confirmImportAction(form(FILE, { reason: 'Too short', version: '14' }))).toEqual({
      ok: false,
      error: 'reason',
    });
    expect(importCatalogue).not.toHaveBeenCalled();
  });

  it('a refused definition comes back named, with its rule; a moved-on catalogue is stale; nothing is revalidated', async () => {
    importCatalogue.mockRejectedValueOnce(new CatalogueImportError('skills', 'python', 'link_target', 'links'));
    expect(await confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).toEqual({
      ok: false,
      error: 'refused',
      group: 'skills',
      entry: 'python',
      code: 'link_target',
      detail: 'links',
    });
    importCatalogue.mockRejectedValueOnce(new CatalogueError('stale'));
    expect(await confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).toEqual({
      ok: false,
      error: 'stale',
    });
    importCatalogue.mockRejectedValueOnce(new Error('connection lost'));
    expect(await confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  // Mutation check: removed the `blockedBy` line from refusal() -> this test failed
  it('a refusal that names an entry in the way passes its name to the page', async () => {
    importCatalogue.mockRejectedValueOnce(
      new CatalogueImportError('skills', 'python', 'live_duplicate', null, 'Python scripting'),
    );
    expect(await confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).toEqual({
      ok: false,
      error: 'refused',
      group: 'skills',
      entry: 'python',
      code: 'live_duplicate',
      detail: null,
      blockedBy: 'Python scripting',
    });
  });

  // SAFETY: mutation check: removed `await platformOperator()` from previewImportAction -> this test failed
  // SAFETY: mutation check: removed `await platformOperator()` from confirmImportAction -> this test failed
  it('Scenario: Only operators import: a workspace admin calling the action directly gets 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(previewImportAction(form(FILE))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    await expect(confirmImportAction(form(FILE, { reason: REASON, version: '14' }))).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;403',
    );
    expect(previewCatalogueImport).not.toHaveBeenCalled();
    expect(importCatalogue).not.toHaveBeenCalled();
  });
});
