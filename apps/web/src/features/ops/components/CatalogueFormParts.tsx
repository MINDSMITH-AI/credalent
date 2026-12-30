'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { EntryState } from '@credalent/jobs';
import { Button, Card, Field, FieldError, FormFooter, Input, Textarea, Tooltip, type CardProps } from '@credalent/ui';
import { Archive, ArchiveRestore, Info, Lock } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { FormEvent, ReactNode } from 'react';
import { LeaveDialog } from '@/features/forms';
import type { Refusal } from '../domain/catalogueEditor.ts';
import { LEVELS, type RecordFormView } from '../domain/catalogueForm.ts';

/*
 * The master-data editors' shared parts (AIV-P1-568, AIV-P1-683, DESIGN.md Forms), from the owner's mockups
 * docs/01-design/artboards/master-data/edit-*.png: cards with a title and one line, tables with a header row, a key
 * locked once saved, the full-width reason and the footer bar fixed to the bottom of the window. Deviations:
 * - The reason is one plain field under the cards on every editor (the job type mockup draws it in a "Publish changes"
 *   card, the other two as a plain field: one style for all). Publishing needs it, as the mockups mark it.
 * - A published or deprecated entry cannot keep a pending draft beside the live version (every save is live, ADR-013
 *   amendment AIV-P2-136), so its bar offers Cancel and Save only.
 */

/**
 * A refusal in words: the rule it broke, never the refused text. `jobTypes` is how many job types use the competency,
 * where the page knows it, for "Used by 2 job types".
 */
export function RefusalText({ error, jobTypes }: { error: Refusal; jobTypes?: number | undefined }) {
  const t = useTranslations('ops.catalogue.editor.errors');
  if (error.error === 'stale') return error.by ? t('stale', { name: error.by }) : t('staleUnknown');
  if (
    error.error === 'restore_family' ||
    error.error === 'restore_kit' ||
    error.error === 'default_competency' ||
    error.error === 'live_duplicate'
  )
    return t(error.error, { name: error.blockedBy ?? '' });
  if (error.error === 'competency_in_use' && jobTypes !== undefined)
    return t('competencyInUseCount', { count: jobTypes });
  if (error.error === 'invalid')
    return t(
      error.field === 'key' || error.field === 'label' || error.field === 'competencies'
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
  'meaning',
  'evidence',
  'levels',
  'indicators',
  'negativeIndicators',
  'appliesTo',
  'core',
  'competencies',
  'weights',
  'skills',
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

/** A card of an editor: its title, a line under it only where it states a rule, and an optional action at the top right. */
export function FormSection({
  title,
  lead,
  action,
  children,
}: {
  title: string;
  lead?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card as="section" contentClassName="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-section text-text">{title}</h2>
          {lead && <p className="text-body text-text-2">{lead}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </Card>
  );
}

/** The two columns of an editor's cards on a wide screen, stacked below `lg`. */
export function EditorColumns({ columns, children }: { columns: string; children: ReactNode }) {
  return <div className={`grid grid-cols-1 items-start gap-6 ${columns}`}>{children}</div>;
}

/** An editor table's frame: the shared Card, flush, its content scrolling sideways when the table is wider. */
export function TableFrame({ children, ...props }: CardProps) {
  return (
    <Card flush tone="inset" contentClassName="overflow-x-auto" {...props}>
      {children}
    </Card>
  );
}
/** Spread on an editor table: its buttons take the dense size on a fine pointer, as in a DataTable. */
export const dense = { 'data-dense': true } as const;
export const th =
  'bg-surface-subtle px-3 py-4 text-start text-label font-bold whitespace-nowrap text-text-2 first:ps-6 last:pe-6';
// No colour here: a cell that needs one (text-2 for an empty table) sets it, without two colours fighting.
export const td = 'border-t border-border px-3 py-4 align-middle text-body first:ps-6 last:pe-6';

/** A column header's ⓘ: the whole explanation is its accessible name, the tooltip shows it on hover, focus and tap. */
export function InfoTip({ text }: { text: string }) {
  return (
    <Tooltip content={text} openOnTap>
      <button
        type="button"
        aria-label={text}
        className="ms-1 inline-grid size-6 place-items-center rounded-full align-middle text-text-2 hover:text-text"
      >
        <Info aria-hidden="true" className="size-4" />
      </button>
    </Tooltip>
  );
}

/** The key: editable while adding (with what it may hold), read-only with a lock once saved. */
export function KeyField({
  adding,
  value,
  error,
  onChange,
  onBlur,
}: {
  adding: boolean;
  value: string;
  error: ReactNode;
  onChange: (key: string) => void;
  onBlur: () => void;
}) {
  const t = useTranslations('ops.catalogue.editor.fields');
  return (
    <Field label={t('key')} help={adding ? t('keyHint') : t('keyFixed')} error={error}>
      {(control) => (
        <span className="relative block">
          <Input
            {...control}
            autoComplete="off"
            spellCheck={false}
            readOnly={!adding}
            className="pe-10 font-mono"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
          />
          {!adding && (
            <Lock
              aria-hidden="true"
              className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
            />
          )}
        </span>
      )}
    </Field>
  );
}

/**
 * The five levels as a table: level, its name, and what each level looks like (one box per level, all required). An
 * error sits under its own row's box. `pill` draws the name as a tag (the skill mockup), else in bold.
 */
export function LevelsTable({
  caption,
  textHeader,
  levels,
  error,
  pill = false,
  onChange,
  onBlur,
}: {
  caption: string;
  textHeader: string;
  levels: Record<(typeof LEVELS)[number], string>;
  error: (field: string) => ReactNode;
  pill?: boolean;
  onChange: (levels: Record<(typeof LEVELS)[number], string>) => void;
  onBlur: (field: string) => void;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const tp = useTranslations('proficiency');
  return (
    <TableFrame>
      <table className="w-full text-text">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${th} w-16`}>
              {t('table.level')}
            </th>
            <th scope="col" className={`${th} w-32`}>
              {t('table.levelName')}
            </th>
            <th scope="col" className={th}>
              {textHeader}
            </th>
          </tr>
        </thead>
        <tbody>
          {LEVELS.map((level) => {
            const message = error(`levels.${level}`);
            const id = `level-${level}`;
            return (
              <tr key={level}>
                <td className={`${td} tabular-nums`}>{level}</td>
                <td className={td}>
                  {pill ? (
                    <span className="inline-flex rounded-tag bg-brand-subtle px-3 py-1 text-chip text-brand-text">
                      {t('levelName', { level })}
                    </span>
                  ) : (
                    <span className="font-bold">{t('levelName', { level })}</span>
                  )}
                </td>
                <td className={`${td} py-2`}>
                  <div className="flex flex-col gap-2">
                    <Textarea
                      id={id}
                      rows={2}
                      maxLength={500}
                      className="resize-y field-sizing-content"
                      aria-label={tp('level', { level })}
                      aria-invalid={message ? true : undefined}
                      aria-describedby={message ? `${id}-error` : undefined}
                      value={levels[level]}
                      onChange={(event) => onChange({ ...levels, [level]: event.target.value })}
                      onBlur={() => onBlur(`levels.${level}`)}
                    />
                    {message && <FieldError id={`${id}-error`}>{message}</FieldError>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableFrame>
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

/**
 * The form around an editor's cards: the full-width reason, then the bottom bar with Archive (Restore when archived) at the far left, then
 * Cancel and the one primary, Save. Save is the main save: it puts the record live (owner, 27 Dec 2026: "publish is the
 * main save"), through a second person when that is on, which the bar says in one line. `entry` is the entry's state,
 * null while adding.
 * Deviations (AIV-P2-244): Restore sits in the footer's `destructive` slot; it is not destructive, it sits apart from
 * Cancel and Save as Archive does. The restore dialog says "Restoring changes none of them" where the ticket's picture
 * says "they do not change".
 */
export function RecordForm({
  form,
  entry,
  onArchive,
  children,
}: {
  form: RecordFormView<{ reason: string }>;
  entry: EntryState | null;
  onArchive?: (() => void) | undefined;
  children: ReactNode;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const ta = useTranslations('ops.secondPerson.ask');
  const tForm = useTranslations('forms');
  const error = useFieldError(form);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void form.onSubmit();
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
    <form ref={form.formRef} noValidate onSubmit={submit} className="flex flex-1 flex-col gap-6">
      {children}
      <Field label={t('fields.reason')} help={t('fields.reasonHint')} error={error('reason')}>
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            maxLength={500}
            className="resize-y"
            value={form.values.reason}
            onChange={(event) => form.onChange({ reason: event.target.value })}
            onBlur={() => form.onBlur('reason')}
          />
        )}
      </Field>
      <FormFooter
        error={barError || undefined}
        unsaved={form.dirty ? t('unsaved') : undefined}
        note={form.asks ? ta('note') : undefined}
        destructive={
          entry === null || !onArchive ? undefined : entry === 'archived' ? (
            // The same state dialog, which restores an archived entry (AIV-P2-244).
            <Button onClick={onArchive}>
              <ArchiveRestore aria-hidden="true" className="size-4" />
              {t('restore')}
            </Button>
          ) : (
            <Button variant="destructive" onClick={onArchive}>
              <Archive aria-hidden="true" className="size-4" />
              {t('archive')}
            </Button>
          )
        }
        cancel={
          <Button variant="ghost" onClick={form.onCancel}>
            {tForm('cancel')}
          </Button>
        }
        main={
          <Button type="submit" variant="primary" disabled={pending}>
            {!pending ? tForm('save') : form.asks ? ta('asking') : tForm('saving')}
          </Button>
        }
      />
      <LeaveDialog open={form.guard.asking} onKeepEditing={form.guard.onKeepEditing} onDiscard={form.guard.onDiscard} />
    </form>
  );
}
