'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Field, Input } from '@credalent/ui';
import type { PackRow } from '../domain/catalogueEditor.ts';
import { masterDataHref } from '../domain/masterData.ts';
import type { PackValues, RecordFormProps } from '../domain/catalogueForm.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { DuplicateNotice, FormSection, ReasonSection, RecordForm, useFieldError } from './CatalogueFormParts.tsx';

const BACK = masterDataHref('industry-packs');

/** Add an industry kit, or edit its label; the key is fixed once saved (AIV-P1-568). `row` is absent when adding. */
export function PackRecordForm({
  form,
  archive,
  entry,
  row,
}: RecordFormProps<PackValues> & { row?: PackRow | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const previousKey = row?.key ?? null;
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;
  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        onArchive={
          row && (() => archive.onChangeState({ entry: 'pack', packKey: row.key }, row.label, row.status, 'archived'))
        }
      >
        <FormSection title={t('sections.pack.title')} lead={t('sections.pack.lead')}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label={t('fields.key')}
              help={previousKey === null ? t('fields.keyHint') : t('fields.keyFixed')}
              error={error('key')}
            >
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  spellCheck={false}
                  readOnly={previousKey !== null}
                  value={values.key}
                  onChange={(event) => onChange({ key: event.target.value })}
                  onBlur={() => onBlur('key')}
                />
              )}
            </Field>
            <Field label={t('fields.label')} error={error('label')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={120}
                  value={values.label}
                  onChange={(event) => onChange({ label: event.target.value })}
                  onBlur={() => onBlur('label')}
                />
              )}
            </Field>
          </div>
          <DuplicateNotice form={form} href={BACK} />
        </FormSection>
        <ReasonSection form={form} />
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
