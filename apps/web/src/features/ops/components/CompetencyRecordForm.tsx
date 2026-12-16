'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Checkbox, Field, FieldError, Input, Label, RadioGroup, RepeatingRows, Textarea } from '@credalent/ui';
import type { CompetencyRow } from '../domain/catalogueEditor.ts';
import { LEVELS, toggleJobType, type CompetencyValues, type RecordFormProps } from '../domain/catalogueForm.ts';
import { packHref } from '../domain/masterData.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { DuplicateNotice, FormSection, ReasonSection, RecordForm, useFieldError } from './CatalogueFormParts.tsx';

/** Add or edit a pack competency: always Desirable; the fairness check's message goes under the field it names. */
export function CompetencyRecordForm({
  draft,
  form,
  archive,
  entry,
  packKey,
  row,
}: RecordFormProps<CompetencyValues> & {
  packKey: string;
  /** Absent when adding. */
  row?: CompetencyRow | undefined;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const tp = useTranslations('proficiency');
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;

  const jobTypeGroup = (list: 'appliesTo' | 'core', legend: string, hint?: string) => {
    const message = error(list);
    const errorId = `catalogue-${list}-error`;
    return (
      <fieldset className="flex flex-col gap-1" aria-describedby={message ? errorId : undefined}>
        <legend className="mb-1 text-label text-text">{legend}</legend>
        {hint && !message && <p className="text-meta text-text-3">{hint}</p>}
        <div className="grid sm:grid-cols-2">
          {draft.jobTypes.map((jobType) => (
            <Checkbox
              key={jobType.key}
              label={jobType.label}
              aria-invalid={message ? true : undefined}
              checked={values[list].includes(jobType.key)}
              onChange={() => onChange(toggleJobType(values, list, jobType.key))}
            />
          ))}
        </div>
        {message && <FieldError id={errorId}>{message}</FieldError>}
      </fieldset>
    );
  };

  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        onArchive={
          row &&
          (() =>
            archive.onChangeState(
              { entry: 'competency', packKey, position: row.position },
              row.name,
              row.status,
              'archived',
            ))
        }
      >
        <FormSection title={t('sections.competency.title')} lead={t('sections.competency.lead')}>
          <Field label={t('fields.name')} error={error('name')}>
            {(control) => (
              <Input
                {...control}
                maxLength={200}
                value={values.name}
                onChange={(event) => onChange({ name: event.target.value })}
                onBlur={() => onBlur('name')}
              />
            )}
          </Field>
          <DuplicateNotice form={form} href={packHref(form.refusal?.duplicateIn ?? packKey)} />
          <dl className="flex flex-col gap-1">
            <dt className="text-label text-text">{t('fields.type')}</dt>
            <dd className="text-body text-text">{t('fields.desirable')}</dd>
            <dd className="text-meta text-text-3">{t('fields.typeHint')}</dd>
          </dl>
        </FormSection>
        <FormSection title={t('sections.content.title')} lead={t('sections.content.lead')}>
          {(['meaning', 'evidence'] as const).map((field) => (
            <Field key={field} label={t(`fields.${field}`)} error={error(field)}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={3}
                  maxLength={1000}
                  className="resize-y"
                  value={values[field]}
                  onChange={(event) => onChange({ [field]: event.target.value })}
                  onBlur={() => onBlur(field)}
                />
              )}
            </Field>
          ))}
          {/* A fixed set, so a grid of rows (a label column and a textarea) with no add or remove; an error sits under its row. */}
          <fieldset className="flex flex-col gap-5">
            <legend className="mb-1 text-label text-text">{t('fields.levels')}</legend>
            {LEVELS.map((level) => {
              const message = error(`levels.${level}`);
              const id = `catalogue-level-${level}`;
              return (
                <div
                  key={level}
                  className="grid grid-cols-[110px_1fr] items-start gap-x-5 max-sm:grid-cols-1 max-sm:gap-y-1.5"
                >
                  <Label htmlFor={id} className="pt-2.5 max-sm:pt-0">
                    {tp('level', { level })}
                  </Label>
                  <div className="flex flex-col gap-1.5">
                    <Textarea
                      id={id}
                      rows={3}
                      maxLength={500}
                      className="resize-y"
                      aria-invalid={message ? true : undefined}
                      aria-describedby={message ? `${id}-error` : undefined}
                      value={values.levels[level]}
                      onChange={(event) => onChange({ levels: { ...values.levels, [level]: event.target.value } })}
                      onBlur={() => onBlur(`levels.${level}`)}
                    />
                    {message && <FieldError id={`${id}-error`}>{message}</FieldError>}
                  </div>
                </div>
              );
            })}
          </fieldset>
        </FormSection>
        <FormSection title={t('sections.relations.title')} lead={t('sections.relations.lead')}>
          {jobTypeGroup('appliesTo', t('fields.appliesTo'))}
          {jobTypeGroup('core', t('fields.core'), t('fields.coreHint'))}
          <RadioGroup
            legend={t('fields.levelNeeded')}
            options={[2, 3].map((level) => ({ value: String(level), label: tp('level', { level }) }))}
            value={String(values.levelNeeded)}
            onValueChange={(value) => onChange({ levelNeeded: value === '2' ? 2 : 3 })}
          />
        </FormSection>
        <FormSection title={t('sections.indicators.title')} lead={t('sections.indicators.lead')}>
          {(['indicators', 'negativeIndicators'] as const).map((field) => (
            <RepeatingRows
              key={field}
              legend={t(`fields.${field}`)}
              hint={t(`fields.${field}Hint`)}
              values={values[field]}
              removeLabel={(value) => t('fields.remove', { value })}
              rowLabel={(n) => t(field === 'indicators' ? 'fields.indicatorRow' : 'fields.negativeIndicatorRow', { n })}
              addLabel={t(field === 'indicators' ? 'fields.addIndicator' : 'fields.addNegativeIndicator')}
              error={(i) => {
                const message = error(`${field}.${i}`);
                return typeof message === 'string' ? message : undefined;
              }}
              onChange={(next) => onChange({ [field]: next })}
              onBlur={(i) => onBlur(`${field}.${i}`)}
            />
          ))}
        </FormSection>
        <ReasonSection form={form} />
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
