'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Input, Label, Select, Textarea } from '@credalent/ui';
import { FileText, Plus } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import {
  FEATURE_GROUPS,
  FEATURE_TYPES,
  routesOf,
  type FeatureFormView,
  type FormField,
} from '../domain/featureMaster.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const DASH = '–';

/** One labelled field with its hint and its refusal, wired for assistive technology. */
function FieldRow({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: (describedBy: string) => ReactNode;
}) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(describedBy)}
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-text-2">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-meta font-semibold text-err-text">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * "Add a feature" and "Edit" on the shared preview-confirm card (AIV-P5-039): the fields, a preview of the row, and a
 * required reason. The key is fixed once stored, so editing shows it but never sends a changed one.
 */
export function FeatureForm(view: FeatureFormView) {
  const t = useTranslations('ops.features');
  const c = useTranslations('ops.workspaces.change');
  const base = useId();
  const edit = view.mode === 'edit';
  const { values, errors } = view;
  const error = (field: FormField) => (errors[field] ? t(`form.errors.${errors[field]}`) : undefined);
  const aria = (field: FormField, describedBy: string) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': describedBy || undefined,
  });
  const text = (field: FormField) => ({
    value: values[field],
    onChange: (e: { target: { value: string } }) => view.onChange(field, e.target.value),
  });
  const label = values.label.trim();
  const empty = (
    <>
      <span aria-hidden="true">{DASH}</span>
      <span className="sr-only">{t('form.empty')}</span>
    </>
  );
  return (
    <ReasonedChange
      labels={{
        open: edit ? t('edit.open') : t('add.open'),
        ...(edit && { openLabel: t('edit.openLabel', { label: view.name }) }),
        title: edit ? t('edit.title', { label: view.name }) : t('add.title'),
        body: edit ? t('edit.body') : t('add.body'),
        confirm: c('confirm'),
        pending: edit ? t('edit.pending') : t('add.pending'),
        cancel: c('cancel'),
        close: c('close'),
        failed: view.failure ? t(`form.errors.${view.failure}`) : c('failed'),
        reason: c('reason'),
      }}
      primary={!edit}
      {...(edit
        ? { icon: <FileText aria-hidden="true" className="size-4" /> }
        : { leadingIcon: <Plus aria-hidden="true" className="size-4" /> })}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('form.reasonHint') }}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done === null ? null : t(edit ? 'edit.done' : 'add.done', { label: view.done })}
    >
      <div className="mt-4 flex flex-col gap-4">
        <FieldRow id={`${base}-label`} label={t('form.label')} error={error('label')}>
          {(d) => <Input id={`${base}-label`} required maxLength={80} {...text('label')} {...aria('label', d)} />}
        </FieldRow>
        <FieldRow
          id={`${base}-key`}
          label={t('form.key')}
          hint={edit ? t('form.keyFixed') : t('form.keyHint')}
          error={error('key')}
        >
          {(d) => (
            <Input
              id={`${base}-key`}
              className="font-mono"
              required
              maxLength={60}
              disabled={edit}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              {...text('key')}
              {...aria('key', d)}
            />
          )}
        </FieldRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow id={`${base}-group`} label={t('form.group')} error={error('group')}>
            {(d) => (
              <Select id={`${base}-group`} required {...text('group')} {...aria('group', d)}>
                <option value="">{t('form.choose')}</option>
                {FEATURE_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {t(`groups.${group}`)}
                  </option>
                ))}
              </Select>
            )}
          </FieldRow>
          <FieldRow id={`${base}-type`} label={t('form.type')} error={error('type')}>
            {(d) => (
              <Select id={`${base}-type`} required {...text('type')} {...aria('type', d)}>
                <option value="">{t('form.choose')}</option>
                {FEATURE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`types.${type}`)}
                  </option>
                ))}
              </Select>
            )}
          </FieldRow>
        </div>
        <FieldRow id={`${base}-routes`} label={t('form.routes')} hint={t('form.routesHint')} error={error('routes')}>
          {(d) => (
            <Textarea
              id={`${base}-routes`}
              className="font-mono"
              required
              rows={3}
              spellCheck={false}
              {...text('routes')}
              {...aria('routes', d)}
            />
          )}
        </FieldRow>
        <section aria-label={t('form.preview')} className="rounded-control border border-border bg-surface-subtle p-3">
          <h3 className="text-meta font-semibold text-text-2">{t('form.preview')}</h3>
          <p className="text-body font-semibold text-text">{label || empty}</p>
          <p className="font-mono text-meta text-text-2">{values.key || empty}</p>
          <p className="text-meta text-text-2">
            {[values.group && t(`groups.${values.group}`), values.type && t(`types.${values.type}`)]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="font-mono text-meta text-text-2">{routesOf(values.routes).join(', ')}</p>
        </section>
      </div>
    </ReasonedChange>
  );
}
