'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Field, Input } from '@credalent/ui';
import type { PackRow } from '../domain/catalogueEditor.ts';
import { masterDataHref } from '../domain/masterData.ts';
import { keyFromName, type PackValues, type RecordFormProps } from '../domain/catalogueForm.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import {
  DuplicateNotice,
  EditorColumns,
  FormSection,
  KeyField,
  RecordForm,
  useFieldError,
} from './CatalogueFormParts.tsx';

const BACK = masterDataHref('industry-packs');

/*
 * An industry kit, in the editors' frame (AIV-P1-683): one card with its name and key. No mockup draws it; it follows
 * edit-job-type.png's details card.
 */

/** Add an industry kit, or edit its name; the key is fixed once saved (AIV-P1-568). `row` is absent when adding. */
export function PackRecordForm({
  form,
  archive,
  entry,
  row,
}: RecordFormProps<PackValues> & { row?: PackRow | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const adding = row === undefined;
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
        <EditorColumns columns="lg:grid-cols-2">
          <FormSection title={t('cards.kit.title')} lead={t('cards.kit.lead')}>
            <Field label={t('fields.name')} error={error('label')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={120}
                  value={values.label}
                  onChange={(event) =>
                    onChange({
                      label: event.target.value,
                      // A new key follows the name until it is edited on its own.
                      ...(adding &&
                        values.key === keyFromName(values.label) && { key: keyFromName(event.target.value) }),
                    })
                  }
                  onBlur={() => onBlur('label')}
                />
              )}
            </Field>
            <DuplicateNotice form={form} href={BACK} />
            <KeyField
              adding={adding}
              value={values.key}
              error={error('key')}
              onChange={(key) => onChange({ key })}
              onBlur={() => onBlur('key')}
            />
          </FormSection>
        </EditorColumns>
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
