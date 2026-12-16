'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  DataTable,
  Dialog,
  DialogFooter,
  Field,
  IconButton,
  Input,
  Select,
  type DataTableColumn,
} from '@credalent/ui';
import { ArrowRightLeft, Pencil } from 'lucide-react';
import type { FormEvent } from 'react';
import type { EditorViewModel } from '../domain/catalogueEditor.ts';
import type { FamiliesView, FamilyRow } from '../domain/families.ts';
import { EntryStatusBadge } from './CatalogueEditor.tsx';
import { RefusalText } from './CatalogueForms.tsx';

// Job families and their roles (AIV-P1-556). New files beside the master data forms, which AIV-P1-568 rebuilds.
// Deviations: no artboard draws this page yet (ArchIntelligence board 8 names it only); the family form is two short
// fields, so a dialog by the Forms rule.

const submit = (save: () => unknown) => (event: FormEvent) => {
  event.preventDefault();
  void save();
};

const familyColumns = (
  t: ReturnType<typeof useTranslations<'ops.catalogue.families'>>,
  view: FamiliesView,
  editor: EditorViewModel,
): DataTableColumn<FamilyRow>[] => [
  { id: 'family', header: t('columns.family'), cell: (row) => <span className="font-bold">{row.label}</span> },
  { id: 'status', header: t('columns.status'), cell: (row) => <EntryStatusBadge status={row.status} /> },
  {
    id: 'roles',
    header: t('columns.roles'),
    cell: (row) =>
      row.roles.length ? row.roles.map((r) => r.label).join(', ') : <span className="text-text-2">{t('noRoles')}</span>,
  },
  {
    id: 'actions',
    header: t('columns.actions'),
    cell: (row) => (
      <div className="flex justify-end gap-1">
        <IconButton
          label={t('renameNamed', { name: row.label })}
          icon={<Pencil aria-hidden="true" className="size-4" />}
          onClick={() => view.onRename(row.key, row.label)}
        />
        <IconButton
          label={t('stateNamed', { name: row.label })}
          icon={<ArrowRightLeft aria-hidden="true" className="size-4" />}
          onClick={() => editor.onChangeState({ entry: 'family', family: row.key }, row.label, row.status)}
        />
      </div>
    ),
  },
];

/** The families, each with its roles, "Add a family", and "Move role" to place a role in a family. */
export function Families({ view, editor }: { view: FamiliesView; editor: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.families');
  const { model } = view;
  const columns = familyColumns(t, view, editor);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body text-text-2">{t('intro')}</p>
        <Button variant="primary" onClick={view.onAdd}>
          {t('add')}
        </Button>
      </div>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={model.families}
        getRowId={(row) => row.key}
        emptyMessage={t('empty')}
      />
      {model.unplaced.length > 0 && (
        <p className="text-body">{t('unplaced', { roles: model.unplaced.map((r) => r.label).join(', ') })}</p>
      )}

      <form noValidate className="flex max-w-[800px] flex-col gap-5" onSubmit={submit(view.onMove)}>
        <h2 className="text-h3">{t('move.title')}</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('move.role')}>
            {(control) => (
              <Select
                {...control}
                value={view.move.jobTypeKey}
                onChange={(e) => view.onMoveChange({ jobTypeKey: e.target.value })}
              >
                <option value="" disabled>
                  {t('move.chooseRole')}
                </option>
                {model.allRoles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('move.family')}>
            {(control) => (
              <Select
                {...control}
                value={view.move.family}
                onChange={(e) => view.onMoveChange({ family: e.target.value })}
              >
                <option value="" disabled>
                  {t('move.chooseFamily')}
                </option>
                {model.targets.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {view.moveError && (
          <p role="alert" className="text-body font-bold text-err-text">
            <RefusalText error={view.moveError} />
          </p>
        )}
        <div>
          <Button type="submit" disabled={view.pending}>
            {view.pending ? t('saving') : t('move.save')}
          </Button>
        </div>
      </form>

      <Dialog
        open={view.form !== null}
        onOpenChange={(open) => !open && view.onClose()}
        title={view.form?.adding ? t('form.addTitle') : t('form.renameTitle')}
        closeLabel={t('form.close')}
      >
        {view.form && (
          <form noValidate className="flex flex-col gap-5" onSubmit={submit(view.onSave)}>
            <Field label={t('form.label')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={120}
                  value={view.form?.label ?? ''}
                  onChange={(e) => view.onFormChange({ label: e.target.value })}
                />
              )}
            </Field>
            <Field
              label={
                <>
                  {t('form.key')}
                  {view.form.adding && <span className="ms-1 font-normal text-text-2">{t('form.optional')}</span>}
                </>
              }
              help={view.form.adding ? t('form.keyHelp') : t('form.keyFixed')}
            >
              {(control) => (
                <Input
                  {...control}
                  className="max-w-[192px] font-mono"
                  maxLength={48}
                  readOnly={!view.form?.adding}
                  value={view.form?.key ?? ''}
                  onChange={(e) => view.onFormChange({ key: e.target.value })}
                />
              )}
            </Field>
            {view.error?.error === 'duplicate' && (
              <Field label={t('form.duplicateReason', { name: view.error.duplicateOf ?? '' })}>
                {(control) => (
                  <Input
                    {...control}
                    maxLength={500}
                    value={view.form?.duplicateReason ?? ''}
                    onChange={(e) => view.onFormChange({ duplicateReason: e.target.value })}
                  />
                )}
              </Field>
            )}
            <DialogFooter>
              {view.error && (
                <p role="alert" className="w-full text-body font-bold text-err-text">
                  <RefusalText error={view.error} />
                </p>
              )}
              <Button onClick={view.onClose}>{t('form.cancel')}</Button>
              <Button type="submit" variant="primary" disabled={view.pending}>
                {view.pending ? t('saving') : view.form.adding ? t('form.add') : t('form.save')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  );
}
