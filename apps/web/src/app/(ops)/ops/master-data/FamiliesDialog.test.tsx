// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { type CatalogueSaveResult, type DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import { familiesModel } from '@/features/ops/domain/families.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { FamiliesClient } from './families/FamiliesClient.tsx';

// AIV-P2-236: the family dialog says what is wrong on the field that is wrong. Synthetic catalogue text only.
const saveFamily = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/features/ops/services/editCatalogue.ts', () => ({
  saveDraftFamilyAction: (input: unknown) => saveFamily(input),
  saveDraftRoleFamilyAction: vi.fn(),
  setEntryStateAction: vi.fn(),
}));

const published = { ...CATALOGUE_V1, packs: [] };
const draft: DraftModel = {
  ...tablesModel({ published: published as Parameters<typeof tablesModel>[0]['published'], draft: null }),
  packs: [],
  usage: null,
};

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => saveFamily.mockReset());
afterEach(cleanup);

const user = userEvent.setup();
const show = () =>
  render(
    <IntlProvider {...intl}>
      <FamiliesClient families={familiesModel(published)} draft={draft} />
    </IntlProvider>,
  );
const add = async () => {
  show();
  await user.click(screen.getByRole('button', { name: 'Add family' }));
};
const edit = async () => {
  show();
  await user.click(screen.getByRole('button', { name: 'Edit Product' }));
};
const submit = (name: string) => user.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('textbox', { name });
/** The field is marked, says why, has the focus, and the message is said once. */
const marked = (field: HTMLInputElement, message: string) => {
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(field);
  expect(screen.getByRole('textbox', { description: (d) => d.includes(message) })).toBe(field);
  expect(screen.getAllByText(message)).toHaveLength(1);
};

describe('Feature: the family dialog marks the wrong field (AIV-P2-236)', () => {
  it('asks for a name on the Name field, not for a key', async () => {
    await add();
    await submit('Add family');
    marked(box(/^Name/), 'Add a name.');
    expect(box(/^Key/).getAttribute('aria-invalid')).toBeNull();
    expect(saveFamily).not.toHaveBeenCalled();
  });

  it('says a bad typed key on the Key field, and clears it as it is edited', async () => {
    await add();
    await user.type(box(/^Name/), 'Sales');
    await user.type(box(/^Key/), 'Bad Key');
    await submit('Add family');
    marked(box(/^Key/), 'Use lower-case letters, digits and underscores for the key.');
    expect(saveFamily).not.toHaveBeenCalled();
    await user.type(box(/^Key/), 's');
    expect(box(/^Key/).getAttribute('aria-invalid')).toBeNull();
  });

  it.each([
    ['', /^Name/, 'This name makes a key that is already in master data. Change the name or type another key.'],
    ['sales', /^Key/, 'That key is already in master data.'],
  ])('says a taken key on the field that made it, with "%s" typed as the key', async (key, name, message) => {
    saveFamily.mockResolvedValue({ ok: false, error: 'key_taken', field: 'key' });
    await add();
    await user.type(box(/^Name/), 'Sales');
    if (key) await user.type(box(/^Key/), key);
    await submit('Add family');
    marked(box(name), message);
  });

  it('asks for a name on the Name field when a rename empties it', async () => {
    await edit();
    await user.clear(box(/^Name/));
    await submit('Save');
    marked(box(/^Name/), 'Add a name.');
    expect(saveFamily).not.toHaveBeenCalled();
  });
});
