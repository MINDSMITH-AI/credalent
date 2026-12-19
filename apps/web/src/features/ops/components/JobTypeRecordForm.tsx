'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Chip,
  Dialog,
  DialogClose,
  DialogFooter,
  Field,
  FieldError,
  IconButton,
  Input,
  RadioGroup,
  Select,
  Textarea,
} from '@credalent/ui';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { JobTypeRow } from '../domain/catalogueEditor.ts';
import {
  keyFromName,
  LEVELS,
  MAX_DEFAULTS,
  newDefault,
  offeredDefaults,
  weightTotal,
  type DefaultValue,
  type JobTypeValues,
  type RecordFormProps,
} from '../domain/catalogueForm.ts';
import { masterDataHref, platformCompetencyEditHref } from '../domain/masterData.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import {
  DuplicateNotice,
  EditorColumns,
  FormSection,
  InfoTip,
  KeyField,
  RecordForm,
  dense,
  TableFrame,
  td,
  th,
  useFieldError,
} from './CatalogueFormParts.tsx';

/*
 * The job type editor, from the owner's mockup docs/01-design/artboards/master-data/edit-job-type.png (AIV-P1-683).
 * Deviations:
 * - No Aliases field: job types have no aliases in master data yet (no backend).
 * - The mockup's "Description" is our "Evidence that counts" (what counts as evidence for the role; the same field).
 * - "Role details" reads "Job type details": house copy never calls a job a role (packages/i18n copy rules).
 * - "Position in Add a job" stays in the details card: without it a job type could not be moved in the Add a job list.
 * - "Add competency" is a secondary button: the footer's "Publish version" is the page's one primary (DESIGN.md).
 * - Requirement tags are ink (Required) and neutral (Desired), not green and blue: a requirement is not a status.
 * - A row's pencil opens a small dialog (weight, level, requirement), the simplest accessible way to edit it.
 */

const BACK = masterDataHref('job-types');

/** Add a job type, or edit its details and default competencies; its key is fixed once saved. */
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
  const nameOf = (key: string) => draft.competencyEntries.find((c) => c.key === key)?.name ?? key;
  const addRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ at: number; row: DefaultValue } | null>(null);

  const rows = values.competencies;
  const total = weightTotal(rows);
  const tableError = error('weights') ?? error('competencies');
  const offered = offeredDefaults(draft, rows).filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const setRows = (next: DefaultValue[]) => onChange({ competencies: next });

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
        <EditorColumns columns="lg:grid-cols-[2fr_3fr]">
          <FormSection title={t('cards.roleDetails.title')} lead={t('cards.roleDetails.lead')}>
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
            <Field
              label={
                <>
                  {t('fields.family')} <span className="font-normal text-text-2">{t('fields.optional')}</span>
                </>
              }
            >
              {(control) => (
                <Select
                  {...control}
                  value={values.family}
                  onChange={(event) => onChange({ family: event.target.value })}
                >
                  {/* Master data cannot take a job type out of its family, so "None" is offered only while it has none. */}
                  <option value="" disabled={(row?.family ?? null) !== null}>
                    {t('fields.noFamily')}
                  </option>
                  {draft.familyOptions.map((family) => (
                    <option key={family.key} value={family.key}>
                      {family.label}
                    </option>
                  ))}
                  {values.family && !draft.familyOptions.some((f) => f.key === values.family) && (
                    <option value={values.family}>{values.family}</option>
                  )}
                </Select>
              )}
            </Field>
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

          <FormSection
            title={t('cards.defaults.title')}
            lead={t('cards.defaults.lead')}
            action={
              <Button ref={addRef} disabled={rows.length >= MAX_DEFAULTS} onClick={() => setPicking(true)}>
                <Plus aria-hidden="true" className="size-4" />
                {t('defaults.add')}
              </Button>
            }
          >
            <TableFrame
              // Publish moves focus here when the table is what blocks the save (no invalid input to focus).
              tabIndex={-1}
              data-invalid={form.shown.weights || form.shown.competencies || tableError ? true : undefined}
              aria-describedby={tableError || (rows.length > 0 && total !== 100) ? 'defaults-error' : undefined}
              className="outline-offset-2 focus:outline-3 focus:outline-focus"
            >
              <table className="w-full text-text" {...dense}>
                <caption className="sr-only">{t('cards.defaults.title')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t('table.competency')}
                    </th>
                    <th scope="col" className={th}>
                      {t('table.weight')}
                    </th>
                    <th scope="col" className={th}>
                      {t('table.level')}
                      <InfoTip text={t('table.levelTip')} />
                    </th>
                    <th scope="col" className={th}>
                      {t('table.requirement')}
                    </th>
                    <th scope="col" className={`${th} text-end`}>
                      {t('table.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className={`${td} text-text-2`}>
                        {t('defaults.none')}
                      </td>
                    </tr>
                  )}
                  {rows.map((d, i) => {
                    const name = nameOf(d.competency);
                    return (
                      <tr key={d.competency}>
                        <td className={td}>
                          <Link
                            href={platformCompetencyEditHref(d.competency) as Route}
                            className="font-bold underline underline-offset-2"
                          >
                            {name}
                          </Link>
                        </td>
                        <td className={`${td} tabular-nums`}>{t('percent', { value: d.weightPercent })}</td>
                        <td className={`${td} tabular-nums`}>{d.levelNeeded}</td>
                        <td className={td}>
                          <Chip tone={d.type === 'mandatory' ? 'ink' : 'neutral'}>{t(`requirement.${d.type}`)}</Chip>
                        </td>
                        <td className={`${td} py-1.5`}>
                          <span className="flex justify-end gap-1">
                            <IconButton
                              label={t('defaults.edit', { name })}
                              icon={<Pencil aria-hidden="true" className="size-4" />}
                              onClick={() => setEditing({ at: i, row: { ...d } })}
                            />
                            <IconButton
                              label={t('fields.remove', { value: name })}
                              icon={<Trash2 aria-hidden="true" className="size-4" />}
                              onClick={() => {
                                setRows(rows.filter((_, j) => j !== i));
                                addRef.current?.focus();
                              }}
                            />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" className={`${td} bg-surface-subtle text-start font-bold`}>
                      {t('table.total')}
                    </th>
                    <td className={`${td} bg-surface-subtle font-bold tabular-nums`}>
                      {/* In the error colour while it is off, with the message and its icon beside it. */}
                      <span className={rows.length > 0 && total !== 100 ? 'text-err-text' : undefined}>
                        {t('percent', { value: total })}
                      </span>
                    </td>
                    <td colSpan={3} className={`${td} bg-surface-subtle`}>
                      {(tableError || (rows.length > 0 && total !== 100)) && (
                        <FieldError id="defaults-error">
                          {/* The word as well as the colour and icon (DESIGN.md: status never by colour alone). */}
                          <span>{t('errorWord')}</span>
                          <span className="font-normal">{tableError ?? t('problems.weights')}</span>
                        </FieldError>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </TableFrame>
            {rows.length >= MAX_DEFAULTS && <p className="text-meta text-text-2">{t('defaults.max')}</p>}
          </FormSection>
        </EditorColumns>
      </RecordForm>

      <Dialog
        open={picking}
        onOpenChange={(open) => {
          setPicking(open);
          if (!open) setQuery('');
        }}
        title={t('defaults.pickTitle')}
        closeLabel={t('close')}
      >
        <div className="flex flex-col gap-4">
          <span className="relative block">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
            />
            <Input
              type="search"
              aria-label={t('defaults.search')}
              placeholder={t('defaults.search')}
              className="ps-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
          {offered.length === 0 ? (
            <p className="text-body text-text-2">{t('defaults.noMatch')}</p>
          ) : (
            <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
              {offered.map((c) => (
                <li key={c.key}>
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => {
                      setRows([...rows, newDefault(c.key, rows)]);
                      setPicking(false);
                      setQuery('');
                    }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    {c.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>

      <DefaultDialog
        editing={editing}
        name={editing ? nameOf(editing.row.competency) : ''}
        onChange={(next) => setEditing((e) => e && { ...e, row: next })}
        onClose={() => setEditing(null)}
        onApply={() => {
          if (editing) setRows(rows.map((r, j) => (j === editing.at ? editing.row : r)));
          setEditing(null);
        }}
      />
      <CatalogueStateDialog view={archive} />
    </>
  );
}

/** A default competency's weight, level and requirement, in a small dialog. */
function DefaultDialog({
  editing,
  name,
  onChange,
  onClose,
  onApply,
}: {
  editing: { at: number; row: DefaultValue } | null;
  name: string;
  onChange: (row: DefaultValue) => void;
  onClose: () => void;
  onApply: () => void;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const tp = useTranslations('proficiency');
  const [checked, setChecked] = useState(false);
  const row = editing?.row;
  const weightOk =
    row !== undefined && Number.isInteger(row.weightPercent) && row.weightPercent >= 1 && row.weightPercent <= 100;
  return (
    <Dialog
      open={editing !== null}
      onOpenChange={(open) => {
        if (!open) {
          setChecked(false);
          onClose();
        }
      }}
      title={t('defaults.edit', { name })}
      closeLabel={t('close')}
    >
      {row && (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            setChecked(true);
            if (!weightOk) return;
            setChecked(false);
            onApply();
          }}
        >
          <Field label={t('fields.weight')} error={checked && !weightOk ? t('defaults.weightRange') : undefined}>
            {(control) => (
              <Input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                className="max-w-32"
                value={Number.isNaN(row.weightPercent) ? '' : row.weightPercent}
                onChange={(event) => onChange({ ...row, weightPercent: event.target.valueAsNumber })}
              />
            )}
          </Field>
          <Field label={t('fields.level')}>
            {(control) => (
              <Select
                {...control}
                value={String(row.levelNeeded)}
                onChange={(event) => onChange({ ...row, levelNeeded: Number(event.target.value) })}
              >
                {LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {tp('level', { level })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <RadioGroup
            legend={t('table.requirement')}
            options={(['mandatory', 'desirable'] as const).map((type) => ({
              value: type,
              label: t(`requirement.${type}`),
            }))}
            value={row.type}
            onValueChange={(type) => onChange({ ...row, type: type === 'desirable' ? 'desirable' : 'mandatory' })}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">{t('cancel')}</Button>
            </DialogClose>
            <Button type="submit" variant="primary">
              {t('defaults.apply')}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
