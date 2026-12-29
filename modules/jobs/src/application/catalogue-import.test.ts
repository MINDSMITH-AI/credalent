import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { CatalogueFile } from '../domain/catalogue-file.ts';
import { applyCatalogueFile, CatalogueImportError } from './catalogue-import.ts';

// AIV-P2-236: the field a save's schema refuses, as the operator reads it. Synthetic catalogue text only.
describe('applyCatalogueFile', () => {
  it('names a field the editor will not take, counting from 1, without the validator’s words', async () => {
    const empty = { families: [], competencies: [], jobTypes: [], skills: [], regions: [], packs: [] };
    const editor = {
      getEditor: async () => ({ draft: { version: 1, ...empty }, published: empty }),
      saveDraftFamily: async () => {
        throw new z.ZodError([{ code: 'custom', path: ['aliases', 0, 'alias'], message: 'validator words' }]);
      },
    } as unknown as Parameters<typeof applyCatalogueFile>[0];
    const file: CatalogueFile = {
      kind: 'credalent.catalogue',
      version: 1,
      scope: 'families',
      families: [{ key: 'sales', label: 'Sales', state: 'published' }],
    };
    const refused = await applyCatalogueFile(editor, 'operator', {
      version: 1,
      revision: 0,
      reason: 'Synthetic import reason',
      file,
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CatalogueImportError);
    expect(refused).toMatchObject({ code: 'invalid', entry: 'sales', detail: 'aliases › 1 › alias' });
  });
});
