'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Checkbox, Dialog, DialogFooter, Input, Label, RadioGroup, Textarea } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { FormEvent, ReactNode } from 'react';
import type { EditorField, EditorViewModel, Refusal } from '../domain/catalogueEditor.ts';
import { packHref } from '../domain/masterData.ts';

/*
 * Deviations from the DESIGN.md "Forms (owner, 16 Dec 2026)" rule, recorded for AIV-P1-555 (the page-form rebuild of
 * these three records is a follow-up, see the PR): a pack, a job type and a competency are still dialogs, though a
 * record with sections is a page form; no fixed footer bar, no "Unsaved changes" note and no "Leave without saving?"
 * guard; the 4.5 artboard is not in the repository yet (#1612), so nothing is ported from it; fields still use the
 * local Field, not the shared one. The duplicate notice and the state dialog are new in this ticket and follow the rule
 * as far as a dialog can (reason required, error replaces the hint, 44 px controls from the shared inputs).
 */

/** A refusal in words: the rule it broke, never the refused text. */
export function RefusalText({ error }: { error: Refusal }) {
  const t = useTranslations('ops.catalogue.editor.errors');
  if (error.error === 'stale') return error.by ? t('stale', { name: error.by }) : t('staleUnknown');
  if (error.error === 'invalid')
    return t(
      error.field === 'key' || error.field === 'label' || error.field === 'starters'
        ? `invalid.${error.field}`
        : 'invalid.other',
    );
  return t(error.error);
}

const fieldId = (field: EditorField) => `catalogue-${field}`;
const errorId = (field: EditorField) => `catalogue-${field}-error`;

/** A labelled field with its hint and, when the save was refused for it, the message under it. */
function Field({
  field,
  label,
  hint,
  error,
  children,
}: {
  field: EditorField;
  label: string;
  hint?: string;
  error: Refusal | null;
  children: (aria: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  // A duplicate has its own notice with the reason box (DuplicateNotice), not a line under the field.
  const refused = error?.field === field && error.error !== 'duplicate';
  const describedBy = [hint && `${fieldId(field)}-hint`, refused && errorId(field)].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={fieldId(field)}>{label}</Label>
      {children({
        id: fieldId(field),
        ...(refused && { 'aria-invalid': true as const }),
        ...(describedBy && { 'aria-describedby': describedBy }),
      })}
      {hint && (
        <p id={`${fieldId(field)}-hint`} className="text-meta text-text-2">
          {hint}
        </p>
      )}
      {refused && error && (
        <p id={errorId(field)} role="alert" className="text-meta font-bold text-err-text">
          <RefusalText error={error} />
        </p>
      )}
    </div>
  );
}

/** "Looks like <existing>" with a link to it, and the reason the operator must give to go on (AIV-P1-555). */
function DuplicateNotice({
  view,
  href,
  reason,
  onReason,
}: {
  view: EditorViewModel;
  href: string;
  reason: string | undefined;
  onReason: (reason: string) => void;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const { error } = view;
  if (error?.error !== 'duplicate') return null;
  return (
    <div className="flex flex-col gap-1">
      <p role="alert" className="text-body font-bold text-err-text">
        {t('errors.looksLike')}{' '}
        <Link href={href as Route} className="underline underline-offset-2">
          {error.duplicateOf}
        </Link>
      </p>
      <Label htmlFor="catalogue-duplicate-reason">{t('fields.duplicateReason')}</Label>
      <Textarea
        id="catalogue-duplicate-reason"
        rows={2}
        maxLength={500}
        aria-describedby="catalogue-duplicate-reason-hint"
        value={reason ?? ''}
        onChange={(event) => onReason(event.target.value)}
      />
      <p id="catalogue-duplicate-reason-hint" className="text-meta text-text-2">
        {t('fields.duplicateReasonHint')}
      </p>
    </div>
  );
}

const FORM_FIELDS: readonly (EditorField | undefined)[] = ['key', 'label', 'name', 'meaning', 'evidence', 'levels'];

/** The refusal of the whole form (stale, failed) when it belongs to no field shown; Reload for a stale draft. */
function FormRefusal({ view, shown }: { view: EditorViewModel; shown: readonly (EditorField | undefined)[] }) {
  const t = useTranslations('ops.catalogue.editor');
  const { error } = view;
  if (!error || (error.field && shown.includes(error.field))) return null;
  return (
    <div role="alert" className="flex w-full flex-wrap items-center gap-2 text-body font-bold text-err-text">
      <RefusalText error={error} />
      {error.error === 'stale' && <Button onClick={view.onReload}>{t('reload')}</Button>}
    </div>
  );
}

function Actions({ view, shown }: { view: EditorViewModel; shown: readonly (EditorField | undefined)[] }) {
  const t = useTranslations('ops.catalogue.editor');
  return (
    <DialogFooter>
      <FormRefusal view={view} shown={shown} />
      <Button onClick={view.onClose}>{t('cancel')}</Button>
      <Button type="submit" variant="primary" disabled={view.pending}>
        {view.pending ? t('saving') : t('save')}
      </Button>
    </DialogFooter>
  );
}

const submit = (view: EditorViewModel) => (event: FormEvent) => {
  event.preventDefault();
  void view.onSave();
};

/** Add a pack, or edit its label (and its key while it is new in the draft). */
export function PackFormDialog({ view }: { view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.editor');
  const form = view.packForm;
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={t(form?.previousKey ? 'editPack' : 'addPack')}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-4" onSubmit={submit(view)}>
          <Field
            field="key"
            label={t('fields.key')}
            hint={form.keyEditable ? t('fields.keyHint') : t('fields.keyFixed')}
            error={view.error}
          >
            {(aria) => (
              <Input
                {...aria}
                autoComplete="off"
                spellCheck={false}
                readOnly={!form.keyEditable}
                value={form.key}
                onChange={(event) => view.onPackChange({ key: event.target.value })}
              />
            )}
          </Field>
          <Field field="label" label={t('fields.label')} error={view.error}>
            {(aria) => (
              <Input
                {...aria}
                maxLength={120}
                value={form.label}
                onChange={(event) => view.onPackChange({ label: event.target.value })}
              />
            )}
          </Field>
          <DuplicateNotice
            view={view}
            href="/ops/master-data/industry-packs"
            reason={form.duplicateReason}
            onReason={(duplicateReason) => view.onPackChange({ duplicateReason })}
          />
          <Actions view={view} shown={FORM_FIELDS} />
        </form>
      )}
    </Dialog>
  );
}

const JOB_TYPE_FIELDS: readonly (EditorField | undefined)[] = [...FORM_FIELDS, 'starters', 'position'];

/** Add a job type, or edit its texts, starters and place (AIV-P2-047); its key is fixed once saved. */
export function JobTypeFormDialog({ view }: { view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.editor');
  const form = view.jobTypeForm;
  const startersRefused = view.error?.field === 'starters';
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={form?.adding ? t('addJobType') : t('editJobType')}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-4" onSubmit={submit(view)}>
          <Field
            field="key"
            label={t('fields.key')}
            hint={form.adding ? t('fields.keyHint') : t('fields.keyFixed')}
            error={view.error}
          >
            {(aria) => (
              <Input
                {...aria}
                autoComplete="off"
                spellCheck={false}
                readOnly={!form.adding}
                value={form.key}
                onChange={(event) => view.onJobTypeChange({ key: event.target.value })}
              />
            )}
          </Field>
          <Field field="label" label={t('fields.label')} error={view.error}>
            {(aria) => (
              <Input
                {...aria}
                maxLength={120}
                value={form.label}
                onChange={(event) => view.onJobTypeChange({ label: event.target.value })}
              />
            )}
          </Field>
          <DuplicateNotice
            view={view}
            href="/ops/master-data/job-types"
            reason={form.duplicateReason}
            onReason={(duplicateReason) => view.onJobTypeChange({ duplicateReason })}
          />
          <Field field="evidence" label={t('fields.evidence')} error={view.error}>
            {(aria) => (
              <Textarea
                {...aria}
                rows={2}
                maxLength={1000}
                value={form.evidence}
                onChange={(event) => view.onJobTypeChange({ evidence: event.target.value })}
              />
            )}
          </Field>
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={startersRefused ? errorId('starters') : undefined}
          >
            <legend className="mb-1 text-body font-bold text-text">{t('fields.starters')}</legend>
            {form.starters.map((starter, i) => (
              <div key={i} className="flex flex-col gap-1">
                <Label htmlFor={`catalogue-starter-${i}`}>{t('fields.starter', { n: i + 1 })}</Label>
                <Input
                  id={`catalogue-starter-${i}`}
                  maxLength={200}
                  aria-invalid={startersRefused || undefined}
                  value={starter}
                  onChange={(event) =>
                    view.onJobTypeChange({ starters: form.starters.map((s, j) => (j === i ? event.target.value : s)) })
                  }
                />
              </div>
            ))}
            {startersRefused && view.error && (
              <p id={errorId('starters')} role="alert" className="text-meta font-bold text-err-text">
                <RefusalText error={view.error} />
              </p>
            )}
          </fieldset>
          <Field
            field="position"
            label={t('fields.position')}
            hint={t('fields.positionHint', { count: view.draft.jobTypes.length })}
            error={view.error}
          >
            {(aria) => (
              <Input
                {...aria}
                type="number"
                inputMode="numeric"
                min={1}
                className="max-w-32"
                value={Number.isNaN(form.position) ? '' : form.position}
                onChange={(event) => view.onJobTypeChange({ position: event.target.valueAsNumber })}
              />
            )}
          </Field>
          <Actions view={view} shown={JOB_TYPE_FIELDS} />
        </form>
      )}
    </Dialog>
  );
}

const LEVELS = [1, 3, 5] as const;
const COMPETENCY_FIELDS: readonly (EditorField | undefined)[] = [...FORM_FIELDS, 'appliesTo', 'core'];

/**
 * Add or edit a pack competency: always Desirable; the fairness
 * check's message goes under the field it names.
 */
export function CompetencyFormDialog({ view }: { view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.editor');
  const form = view.competencyForm;
  const jobTypeGroup = (list: 'appliesTo' | 'core', legend: string, hint?: string) => (
    <fieldset className="flex flex-col" aria-describedby={view.error?.field === list ? errorId(list) : undefined}>
      <legend className="mb-1 text-body font-bold text-text">{legend}</legend>
      {hint && <p className="text-meta text-text-2">{hint}</p>}
      <div className="grid sm:grid-cols-2">
        {view.draft.jobTypes.map((jobType) => (
          <Checkbox
            key={jobType.key}
            label={jobType.label}
            checked={form?.[list].includes(jobType.key) ?? false}
            onChange={() => view.onToggleJobType(list, jobType.key)}
          />
        ))}
      </div>
      {view.error?.field === list && (
        <p id={errorId(list)} role="alert" className="text-meta font-bold text-err-text">
          <RefusalText error={view.error} />
        </p>
      )}
    </fieldset>
  );
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={t(form?.position === null ? 'addCompetency' : 'editCompetency')}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-4" onSubmit={submit(view)}>
          <Field field="name" label={t('fields.name')} error={view.error}>
            {(aria) => (
              <Input
                {...aria}
                maxLength={200}
                value={form.name}
                onChange={(event) => view.onCompetencyChange({ name: event.target.value })}
              />
            )}
          </Field>
          <DuplicateNotice
            view={view}
            href={packHref(view.error?.duplicateIn ?? form.packKey)}
            reason={form.duplicateReason}
            onReason={(duplicateReason) => view.onCompetencyChange({ duplicateReason })}
          />
          {(['meaning', 'evidence'] as const).map((field) => (
            <Field key={field} field={field} label={t(`fields.${field}`)} error={view.error}>
              {(aria) => (
                <Textarea
                  {...aria}
                  rows={2}
                  maxLength={1000}
                  value={form[field]}
                  onChange={(event) => view.onCompetencyChange({ [field]: event.target.value })}
                />
              )}
            </Field>
          ))}
          {LEVELS.map((level) => (
            <div key={level} className="flex flex-col gap-1">
              <Label htmlFor={`catalogue-level-${level}`}>{t('fields.level', { level })}</Label>
              <Textarea
                id={`catalogue-level-${level}`}
                rows={2}
                maxLength={500}
                aria-invalid={view.error?.field === 'levels' || undefined}
                aria-describedby={view.error?.field === 'levels' ? errorId('levels') : undefined}
                value={form.levels[level]}
                onChange={(event) =>
                  view.onCompetencyChange({ levels: { ...form.levels, [level]: event.target.value } })
                }
              />
            </div>
          ))}
          {view.error?.field === 'levels' && (
            <p id={errorId('levels')} role="alert" className="text-meta font-bold text-err-text">
              <RefusalText error={view.error} />
            </p>
          )}
          {jobTypeGroup('appliesTo', t('fields.appliesTo'))}
          {jobTypeGroup('core', t('fields.core'), t('fields.coreHint'))}
          <RadioGroup
            legend={t('fields.levelNeeded')}
            options={[2, 3].map((level) => ({ value: String(level), label: t('fields.level', { level }) }))}
            value={String(form.levelNeeded)}
            onValueChange={(value) => view.onCompetencyChange({ levelNeeded: value === '2' ? 2 : 3 })}
          />
          <dl className="flex flex-col gap-1">
            <dt className="text-body font-bold text-text">{t('fields.type')}</dt>
            <dd className="text-body text-text">{t('fields.desirable')}</dd>
            <dd className="text-meta text-text-2">{t('fields.typeHint')}</dd>
          </dl>
          <Actions view={view} shown={COMPETENCY_FIELDS} />
        </form>
      )}
    </Dialog>
  );
}
