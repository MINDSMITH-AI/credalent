'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Field, FieldError, Input, Label, Textarea } from '@credalent/ui';
import { masterDataHref } from '../domain/masterData.ts';
import type { JobTypeRow } from '../domain/catalogueEditor.ts';
import type { JobTypeValues, RecordFormProps } from '../domain/catalogueForm.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { DuplicateNotice, FormSection, ReasonSection, RecordForm, useFieldError } from './CatalogueFormParts.tsx';

const BACK = masterDataHref('job-types');

/** Add a job type, or edit its texts, starters and place in Add a job (AIV-P2-047); its key is fixed once saved. */
export function JobTypeRecordForm({
  draft,
  form,
  archive,
  entry,
  row,
}: RecordFormProps<JobTypeValues> & { row?: JobTypeRow | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const adding = row === undefined;
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;
  const startersError = error('starters');
  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        onArchive={
          row &&
          (() => archive.onChangeState({ entry: 'jobType', jobTypeKey: row.key }, row.label, row.status, 'archived'))
        }
      >
        <FormSection title={t('sections.jobType.title')} lead={t('sections.jobType.lead')}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label={t('fields.key')}
              help={adding ? t('fields.keyHint') : t('fields.keyFixed')}
              error={error('key')}
            >
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  spellCheck={false}
                  readOnly={!adding}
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
          <Field label={t('fields.evidence')} error={error('evidence')}>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={1000}
                className="resize-y"
                value={values.evidence}
                onChange={(event) => onChange({ evidence: event.target.value })}
                onBlur={() => onBlur('evidence')}
              />
            )}
          </Field>
        </FormSection>
        <FormSection title={t('sections.starters.title')} lead={t('sections.starters.lead')}>
          <fieldset
            className="flex flex-col gap-5"
            aria-describedby={startersError ? 'catalogue-starters-error' : undefined}
          >
            <legend className="sr-only">{t('fields.starters')}</legend>
            {values.starters.map((starter, i) => (
              // The four starters are a fixed set, in a fixed order: the index is their identity.
              <div key={i} className="flex flex-col gap-1.5">
                <Label htmlFor={`catalogue-starter-${i}`}>{t('fields.starter', { n: i + 1 })}</Label>
                <Input
                  id={`catalogue-starter-${i}`}
                  maxLength={200}
                  aria-invalid={startersError ? true : undefined}
                  value={starter}
                  onChange={(event) =>
                    onChange({ starters: values.starters.map((s, j) => (j === i ? event.target.value : s)) })
                  }
                  onBlur={() => onBlur('starters')}
                />
              </div>
            ))}
            {startersError && <FieldError id="catalogue-starters-error">{startersError}</FieldError>}
          </fieldset>
          <Field
            label={t('fields.position')}
            help={t('fields.positionHint', { count: draft.jobTypes.length })}
            error={error('position')}
          >
            {(control) => (
              <Input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                className="max-w-32"
                value={Number.isNaN(values.position) ? '' : values.position}
                onChange={(event) => onChange({ position: event.target.valueAsNumber })}
                onBlur={() => onBlur('position')}
              />
            )}
          </Field>
        </FormSection>
        <ReasonSection form={form} />
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
