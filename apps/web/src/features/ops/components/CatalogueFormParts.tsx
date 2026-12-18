'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { EntryState } from '@credalent/jobs';
import { Button, Card, Field, FormFooter, Textarea } from '@credalent/ui';
import { Archive } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { FormEvent, ReactNode } from 'react';
import { LeaveDialog } from '@/features/forms';
import type { Refusal } from '../domain/catalogueEditor.ts';
import type { RecordFormView } from '../domain/catalogueForm.ts';

/*
 * The master-data record forms' shared parts (AIV-P1-568, DESIGN.md Forms). Deviations: the 4.5 "Competency editor (Forms
 * rule)" artboard is not in the repository yet, so nothing is ported from it (#1612); a published or deprecated entry
 * cannot keep a pending draft beside the live version (every master-data save is live, ADR-013 amendment AIV-P2-136),
 * so its form offers Cancel and "Publish version" only; the bar is `sticky` to the bottom of the window inside the
 * form's own width, so a short form shows it under its last section.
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

const PROBLEM_FIELDS = [
  'key',
  'label',
  'name',
  'category',
  'description',
  'aliases',
  'links',
  'meaning',
  'evidence',
  'levels',
  'indicators',
  'negativeIndicators',
  'appliesTo',
  'core',
  'starters',
  'position',
  'reason',
] as const;
const isProblemField = (field: string): field is (typeof PROBLEM_FIELDS)[number] =>
  (PROBLEM_FIELDS as readonly string[]).includes(field);

/** The message under a field: what to fix when it was checked, else the server's refusal when it named the field. */
export function useFieldError({ shown, refusal }: Pick<RecordFormView<object>, 'shown' | 'refusal'>) {
  const t = useTranslations('ops.catalogue.editor.problems');
  return (field: string): ReactNode => {
    const base = field.split('.')[0] ?? field;
    if (shown[field] && isProblemField(base)) return t(base);
    // A duplicate has its own notice with the reason box (DuplicateNotice), not a line under the field.
    if (refusal?.field === field && refusal.error !== 'duplicate') return <RefusalText error={refusal} />;
    return undefined;
  };
}

/** A section of a record: a card with its heading and one line saying what it covers. */
export function FormSection({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <Card as="section" level={2} title={title} contentClassName="flex flex-col gap-5">
      <p className="-mt-2 text-body text-text-2">{lead}</p>
      {children}
    </Card>
  );
}

/** "Looks like <existing>" with a link to it, and the reason the operator must give to go on (AIV-P1-555). */
export function DuplicateNotice({
  form,
  href,
}: {
  form: Pick<RecordFormView<{ duplicateReason: string }>, 'refusal' | 'values' | 'onChange'>;
  href: string;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const { refusal } = form;
  if (refusal?.error !== 'duplicate') return null;
  // The notice is the field's error: it replaces the help, is announced with the field and sets it invalid.
  return (
    <Field
      label={t('fields.duplicateReason')}
      error={
        <>
          {t('errors.looksLike')}{' '}
          <Link href={href as Route} className="underline underline-offset-2">
            {refusal.duplicateOf}
          </Link>
          {`. ${t('fields.duplicateReasonHint')}`}
        </>
      }
    >
      {(control) => (
        <Textarea
          {...control}
          rows={2}
          maxLength={500}
          value={form.values.duplicateReason}
          onChange={(event) => form.onChange({ duplicateReason: event.target.value })}
        />
      )}
    </Field>
  );
}

/** The publish section's one field: the reason the version exists, written to the audit log. */
export function ReasonSection({
  form,
}: {
  form: Pick<RecordFormView<{ reason: string }>, 'values' | 'onChange' | 'onBlur' | 'shown' | 'refusal'>;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const error = useFieldError(form);
  return (
    <FormSection title={t('publish.title')} lead={t('publish.lead')}>
      <Field label={t('fields.reason')} help={t('fields.reasonHint')} error={error('reason')}>
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            maxLength={500}
            className="resize-y"
            value={form.values.reason}
            onChange={(event) => form.onChange({ reason: event.target.value })}
            onBlur={() => form.onBlur('reason')}
          />
        )}
      </Field>
    </FormSection>
  );
}

/**
 * The form around a record's sections and its footer bar: Cancel, then "Add as draft" or "Save draft" (a new entry or a
 * draft one), then the one primary "Publish version". `entry` is the entry's state, null while adding.
 */
export function RecordForm({
  form,
  entry,
  onArchive,
  publishOnly,
  children,
}: {
  form: RecordFormView<{ reason: string }>;
  entry: EntryState | null;
  onArchive?: (() => void) | undefined;
  /** No draft button: approving a proposed skill publishes it (nothing proposed is offered before). */
  publishOnly?: boolean | undefined;
  children: ReactNode;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void form.onSubmit('publish');
  };
  const { refusal, pending } = form;
  // A refusal that names a field is under it; the rest is the bar's first line.
  const barError = refusal && !refusal.field && refusal.error !== 'duplicate' && (
    <>
      <RefusalText error={refusal} />
      {refusal.error === 'stale' && (
        <Button variant="secondary" size="compact" onClick={() => window.location.reload()}>
          {t('reload')}
        </Button>
      )}
    </>
  );
  return (
    <form ref={form.formRef} noValidate onSubmit={submit} className="flex max-w-200 flex-col gap-6">
      {children}
      <FormFooter
        error={barError || undefined}
        unsaved={form.dirty ? t('unsaved') : undefined}
        destructive={
          entry !== null && entry !== 'archived' && onArchive ? (
            <Button variant="destructive" onClick={onArchive}>
              <Archive aria-hidden="true" className="size-4" />
              {t('archive')}
            </Button>
          ) : undefined
        }
      >
        <Button variant="ghost" onClick={form.onCancel}>
          {t('cancel')}
        </Button>
        {!publishOnly && (entry === null || entry === 'draft') && (
          <Button variant="secondary" disabled={pending !== null} onClick={() => void form.onSubmit('draft')}>
            {entry === null ? t('addAsDraft') : t('saveDraft')}
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={pending !== null}>
          {pending === 'publish' ? t('publishing') : t('publishVersion')}
        </Button>
      </FormFooter>
      <LeaveDialog open={form.guard.asking} onKeepEditing={form.guard.onKeepEditing} onDiscard={form.guard.onDiscard} />
    </form>
  );
}
