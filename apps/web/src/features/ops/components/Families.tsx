'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Field, Input, Select, type DataTableColumn } from '@credalent/ui';
import type { FormEvent } from 'react';
import type { EditorViewModel } from '../domain/catalogueEditor.ts';
import type { FamiliesView, FamilyRow } from '../domain/families.ts';
import type { MasterListModel } from '../domain/masterData.ts';
import { RefusalText } from './CatalogueFormParts.tsx';
import { keyText, ListRowActions, MasterList, statusAndActions, strong } from './MasterList.tsx';

// Job families and their job types (AIV-P1-556), in the master data list layout (skills-list.png, AIV-P1-683).
// Deviations: the mockup draws Skills, not this page; the family form is two short fields, so a dialog by the Forms
// rule, and Move a job type stays a short form under the list.

const submit = (save: () => unknown) => (event: FormEvent) => {
  event.preventDefault();
  void save();
};

const familyColumns = (
  t: ReturnType<typeof useTranslations<'ops.catalogue'>>,
  view: FamiliesView,
  editor: EditorViewModel,
): DataTableColumn<FamilyRow>[] => [
  { id: 'family', header: t('families.columns.family'), cell: (row) => strong(row.label) },
  {
    id: 'roles',
    header: t('families.columns.roles'),
    numeric: true,
    cell: (row) => <span className="tabular-nums">{row.roles.length}</span>,
  },
  { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => keyText(row.key) },
  ...statusAndActions<FamilyRow>(t, (row) => (
    <ListRowActions
      name={row.label}
      entryKey={row.key}
      edit={{ onClick: () => view.onRename(row.key, row.label) }}
      onState={() => editor.onChangeState({ entry: 'family', family: row.key }, row.label, row.status)}
      archived={row.status === 'archived'}
      view={editor}
    />
  )),
];

/** The families, each with its roles, "Add a family", and "Move role" to place a role in a family. */
export function Families({
  view,
  editor,
  list,
}: {
  view: FamiliesView;
  editor: EditorViewModel;
  list: MasterListModel<FamilyRow>;
}) {
  const t = useTranslations('ops.catalogue.families');
  const tc = useTranslations('ops.catalogue');
  const ta = useTranslations('ops.secondPerson.ask');
  const tForm = useTranslations('forms');
  // The operator's role may not publish alone: each save here only asks a second person, and its button says so.
  const asks = editor.draft?.asks ?? false;
  const { model, error } = view;
  // A refusal that names the name or the key is under that field; the rest is in the footer.
  const fieldError = (field: 'label' | 'key') =>
    error && error.error !== 'duplicate' && error.field === field ? (
      // On the name, a taken key is the one made from it.
      field === 'label' && error.error === 'key_taken' ? (
        t('form.madeKeyTaken')
      ) : (
        <RefusalText error={error} />
      )
    ) : undefined;
  const footerError = error && !fieldError('label') && !fieldError('key') ? error : null;
  return (
    <div className="flex flex-col gap-6">
      <MasterList
        kind="families"
        caption={t('caption')}
        columns={familyColumns(tc, view, editor)}
        list={list}
        getRowId={(row) => row.key}
      />
      {model.unplaced.length > 0 && (
        <p className="text-body">{t('unplaced', { roles: model.unplaced.map((r) => r.label).join(', ') })}</p>
      )}

      <form noValidate className="flex max-w-[800px] flex-col gap-5" onSubmit={submit(view.onMove)}>
        <h2 className="font-display text-section text-text">{t('move.title')}</h2>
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
            {asks ? (view.pending ? ta('asking') : ta('move')) : view.pending ? t('saving') : t('move.save')}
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
          <form ref={view.formRef} noValidate className="flex flex-col gap-5" onSubmit={submit(view.onSave)}>
            <Field label={t('form.label')} error={fieldError('label')}>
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
              error={fieldError('key')}
            >
              {(control) => (
                <Input
                  {...control}
                  className="max-w-48 font-mono"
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
            <DialogFooter
              cancel={<Button onClick={view.onClose}>{t('form.cancel')}</Button>}
              main={
                <Button type="submit" variant="primary" disabled={view.pending}>
                  {view.pending
                    ? asks
                      ? ta('asking')
                      : t('saving')
                    : view.form.adding
                      ? t('form.add')
                      : tForm('save')}
                </Button>
              }
            >
              {footerError && (
                <p role="alert" className="w-full text-body font-bold text-err-text">
                  <RefusalText error={footerError} />
                </p>
              )}
              {asks && <p className="w-full text-meta text-text-2">{ta('note')}</p>}
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  );
}
