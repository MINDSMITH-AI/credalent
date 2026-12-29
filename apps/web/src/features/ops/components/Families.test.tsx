// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import type { EditorViewModel } from '../domain/catalogueEditor.ts';
import { familiesModel, type FamiliesView } from '../domain/families.ts';
import { LIST_START, listPage } from '../domain/masterData.ts';
import { Families } from './Families.tsx';

// AIV-P1-556: the operator's Families page. Synthetic catalogue text only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const v1 = {
  ...CATALOGUE_V1,
  jobTypes: CATALOGUE_V1.jobTypes.map((t) => (t.key === 'sales' ? { ...t, family: null } : t)),
  packs: [],
};
const view = (over: Partial<FamiliesView> = {}): FamiliesView => ({
  model: familiesModel(v1),
  form: null,
  formRef: { current: null },
  error: null,
  move: { jobTypeKey: '', family: '' },
  moveError: null,
  pending: false,
  onAdd: vi.fn(),
  onRename: vi.fn(),
  onFormChange: vi.fn(),
  onClose: vi.fn(),
  onSave: vi.fn(),
  onMoveChange: vi.fn(),
  onMove: vi.fn(),
  ...over,
});
function Page({ v, editor }: { v: FamiliesView; editor: EditorViewModel }) {
  const list = {
    ...listPage(v.model.families, LIST_START, (r) => r.label),
    ...LIST_START,
    onFilter: vi.fn(),
    onPage: vi.fn(),
  };
  return <Families view={v} editor={editor} list={list} />;
}
const show = (v: FamiliesView, editor = { onChangeState: vi.fn(), copiedKey: null, onCopyKey: vi.fn() }) => {
  render(
    <IntlProvider {...intl}>
      <Page v={v} editor={editor as unknown as EditorViewModel} />
    </IntlProvider>,
  );
  return editor;
};

describe('Families (AIV-P1-556)', () => {
  it('lists each family with its job types count and key, and the job types no family holds yet', () => {
    show(view());
    // The list has the move form under it: it does not hold the page in place (AIV-P1-760).
    expect(document.querySelector('[data-fill]')).toBeNull();
    const row = screen.getByRole('row', { name: /AI and LLM engineering/ });
    expect(row.textContent).toContain('Live');
    expect(row.textContent).toContain('ai_llm');
    expect(screen.getByText(/Not in a family yet: Sales/)).toBeTruthy();
  });

  it('renames and changes state by keyboard, naming the family on each button', async () => {
    const v = view();
    const editor = show(v);
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'Edit Product' }).focus();
    await user.keyboard('{Enter}');
    expect(v.onRename).toHaveBeenCalledWith('product', 'Product');
    await user.click(screen.getByRole('button', { name: 'More actions for Product' }));
    await user.click(screen.getByRole('menuitem', { name: 'Change state…' }));
    expect(editor.onChangeState).toHaveBeenCalledWith({ entry: 'family', family: 'product' }, 'Product', 'live');
  });

  it('moves a job type to a family the operator chooses', async () => {
    const v = view({ move: { jobTypeKey: 'sales', family: 'product' } });
    show(v);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move job type' }));
    expect(v.onMove).toHaveBeenCalled();
  });

  it('shows a saved family key as read-only, fixed once saved', () => {
    show(view({ form: { adding: false, key: 'product', label: 'Product', duplicateReason: '' } }));
    const key = screen.getByLabelText('Key') as HTMLInputElement;
    expect(key.readOnly).toBe(true);
    expect(screen.getByText('Fixed once saved')).toBeTruthy();
  });

  it('says why a move was refused', () => {
    show(view({ moveError: { ok: false, error: 'family' } }));
    expect(screen.getByRole('alert').textContent).toContain('Choose a family that is published or deprecated.');
  });
});
