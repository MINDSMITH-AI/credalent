'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Button,
  Card,
  Checkbox,
  Chip,
  ClockIcon,
  DataTable,
  FilePicker,
  Label,
  PeopleIcon,
  PreviewBanner,
  Select,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { RowChoices } from './RowChoices.tsx';
import { RIGHT_TO_PROCESS_KEY } from '@/features/add-applicants/domain/addApplicants.ts';
import type { DirectUpload } from '@/features/files';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import {
  addedKey,
  asking,
  FIELDS,
  onJobOf,
  peopleOf,
  usableRows,
  type Added,
  type Answer,
  type Answers,
  type SheetActionError,
  type SheetField,
  type SheetImportView,
} from '../domain/sheetImport.ts';

// AIV-P1-103: "Spreadsheet or job board export" on Bring in candidates (docs/01-design/artboards/Import.dc.html draws
// only its card: "A CSV or Excel file with a name, email and CV link per row. Credalent maps the columns for you." and
// "Import file"). No artboard draws the steps after it, so they are built from the shared Card, FilePicker, Select,
// DataTable, Checkbox and PreviewBanner. Deviations:
// - the card's entry on the Bring in candidates page is the session lead's (it links here); this page repeats its copy;
// - the check before adding is this ticket's part of AIV-P1-102: the people to add with source "Spreadsheet" and each
//   unusable row by its number only; AIV-P1-214 adds the artboard's "Duplicates and submissions" column with the Add
//   CVs check's "Also in" and "Submitted to" flags, and the caption's "already submitted to this client" clause;
// - no "New" or "Duplicate merged" in that column: a row is matched by its email only, so a person with no other job
//   reads the same as someone new; the column is empty for both. A row of a person listed above it reads "Same person as
//   row 2" and is not counted again (AIV-P1-782);
// - no "Work found" and "Consent" columns: no CV is read before the add, and nobody is held back one by one
//   (AIV-P1-104), as in "Add applicants";
// - a row whose person is already on this job (AIV-P1-172) is one of those rows, "Already on this job", not a table row;
// - a row whose email is on one record and whose phone is on another (AIV-P1-789) asks what to do under the table
//   (RowChoices.tsx), with nothing preselected;
// - the confirmation above the add button is AIV-P1-104's, as in "Add applicants".

/** The page's state and handlers, from useSheetImportController. */
export type SheetImportStepProps = {
  jobTitle: string;
  view: SheetImportView | null;
  upload: DirectUpload;
  accept: string;
  onSelectFile: (file: File) => void;
  mapping: SheetImportView['mapping'] | null;
  onMappingChange: (field: SheetField, column: number | null) => void;
  canConfirmMapping: boolean;
  onConfirmMapping: () => void;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  /** Rejects on a refusal, so the preview says nothing changed. */
  onAdd: () => Promise<void>;
  /** How many people the add just added, and how many of their CVs are read next; null until then (and on a reload). */
  added: Added | null;
  /** The rows that match two people (AIV-P1-789): each one's answer, and those that changed since it was given. */
  answers: Answers;
  onAnswer: (row: number, answer: Answer) => void;
  changedRows: readonly number[];
  onStartOver: () => void;
  pending: boolean;
  error: SheetActionError | null;
};

type Props = { readOnly: true } | ({ readOnly?: false } & SheetImportStepProps);

export function SheetImport(props: Props) {
  const t = useTranslations('sheetImport');
  const tAccess = useTranslations('access');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-section text-text">{t('title')}</h2>
        {props.readOnly && <p className="max-w-[80ch] text-body text-text-2">{tAccess('forbidden')}</p>}
      </div>
      {!props.readOnly && <Step {...props} />}
    </div>
  );
}

function Step(p: Exclude<Props, { readOnly: true }>) {
  const t = useTranslations('sheetImport');
  const view = p.view;
  const added = view?.status === 'added' ? p.added : null;
  return (
    <>
      {/* Mounted empty on every step, so the message is announced when it arrives (SuccessBanner). */}
      <SuccessBanner>
        {added !== null &&
          t(addedKey(added), {
            count: added.count,
            read: added.read,
            missing: added.count - added.read,
            title: p.jobTitle,
          })}
      </SuccessBanner>
      {!view ? (
        <Choose {...p} />
      ) : view.status === 'reading' || view.status === 'fetching' ? (
        <Card>
          <output className="text-body text-text">{t(view.status)}</output>
        </Card>
      ) : view.status === 'unreadable' ? (
        <Card>
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-body text-text">
              {t(view.problem === 'too_many_rows' ? 'tooManyRows' : 'unreadable')}
            </p>
            <Button onClick={p.onStartOver}>{t('another')}</Button>
          </div>
        </Card>
      ) : view.status === 'mapping' ? (
        <Mapping {...p} view={view} />
      ) : view.status === 'ready' ? (
        <Check {...p} view={view} />
      ) : (
        <Link href={jobPageHref(view.jobId, 'candidates') as Route} className="text-body text-action-text underline">
          {t('toCandidates')}
        </Link>
      )}
    </>
  );
}

function Choose(p: Exclude<Props, { readOnly: true }>) {
  const t = useTranslations('sheetImport');
  const tFiles = useTranslations('files');
  const { upload } = p;
  return (
    <Card>
      <FilePicker
        label={t('choose')}
        hint={t('hint')}
        accept={p.accept}
        onSelect={(files) => files[0] && p.onSelectFile(files[0])}
        disabled={upload.phase === 'uploading' || upload.phase === 'checking' || p.pending}
        progress={upload.phase === 'uploading' ? upload.percent : null}
        status={
          upload.phase === 'uploading'
            ? tFiles('uploading', { percent: upload.percent })
            : upload.phase === 'checking' || p.pending
              ? t('checking')
              : null
        }
        error={upload.phase === 'error' ? tFiles(upload.message) : p.error && t(`errors.${p.error}`)}
      />
    </Card>
  );
}

function Mapping(p: Exclude<Props, { readOnly: true }> & { view: SheetImportView }) {
  const t = useTranslations('sheetImport.mapping');
  const tErrors = useTranslations('sheetImport.errors');
  return (
    <Card>
      <div className="flex flex-col gap-4">
        <h3 className="text-card text-text">{t('title')}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(({ field, required }) => (
            <div key={field} className="flex flex-col gap-2">
              <Label htmlFor={`sheet-${field}`}>{t(`fields.${field}`)}</Label>
              <Select
                id={`sheet-${field}`}
                required={required}
                value={String(p.mapping?.[field] ?? '')}
                onChange={(event) =>
                  p.onMappingChange(field, event.target.value === '' ? null : Number(event.target.value))
                }
              >
                <option value="">{required ? t('choose') : t('none')}</option>
                {p.view.headers.map((header, column) => (
                  // Column positions are the values: two columns may share a name.
                  // oxlint-disable-next-line react/no-array-index-key -- the column's position is its identity here
                  <option key={column} value={column}>
                    {header || t('unnamed', { column: column + 1 })}
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </div>
        {p.error && (
          <p role="alert" className="text-body text-err-text">
            {tErrors(p.error)}
          </p>
        )}
        <ButtonRow
          cancel={
            <Button variant="ghost" onClick={p.onStartOver}>
              {t('another')}
            </Button>
          }
          main={
            <Button variant="primary" disabled={!p.canConfirmMapping} onClick={p.onConfirmMapping}>
              {t('confirm')}
            </Button>
          }
        />
      </div>
    </Card>
  );
}

type Person = ReturnType<typeof usableRows>[number];

/** A row's flags from the Add CVs check (AIV-P1-214), the same words and icons; a warning, never a block. */
function FlagsCell({ person }: { person: Person }) {
  const t = useTranslations('addApplicants.check');
  const ts = useTranslations('sheetImport.check');
  return (
    <span className="flex flex-wrap items-center gap-1">
      {person.match && (
        <Chip tone="warn" icon={<PeopleIcon />}>
          {ts('twoPeople')}
        </Chip>
      )}
      {person.repeatOf !== null && (
        <Chip tone="info" icon={<PeopleIcon />}>
          {ts('repeat', { row: person.repeatOf })}
        </Chip>
      )}
      {person.alsoIn.map((title) => (
        <Chip key={title} tone="info" icon={<PeopleIcon />}>
          {t('alsoInChip', { title })}
        </Chip>
      ))}
      {person.submitted && (
        <Chip tone="warn" icon={<ClockIcon />}>
          {t('submitted', { client: person.submitted.client, at: person.submitted.at })}
        </Chip>
      )}
    </span>
  );
}
const flagsCell = (person: Person) => <FlagsCell person={person} />;

function Check(p: Exclude<Props, { readOnly: true }> & { view: SheetImportView }) {
  const t = useTranslations('sheetImport.check');
  const tSheet = useTranslations('sheetImport');
  const tc = useTranslations();
  const people = peopleOf(p.view, p.answers);
  const asks = asking(p.view, p.answers);
  const unanswered = asks.filter((r) => r.answer === null).map((r) => r.row);
  // Skipping every row leaves nobody to add, but the choices are still theirs to change.
  const usable = usableRows(p.view);
  const onJob = onJobOf(p.view);
  const submitted = people.filter((r) => r.submitted).length;
  const notes = p.view.rows.flatMap((r): { row: number; message: ReactNode }[] =>
    r.problem !== null
      ? [{ row: r.row, message: tSheet(`problems.${r.problem}`) }]
      : r.cv === 'unreadable'
        ? [{ row: r.row, message: tSheet('problems.cv_unreadable') }]
        : [],
  );
  const tCards = useTranslations('tableCards');
  const columns: DataTableColumn<Person>[] = [
    { id: 'row', header: t('row'), cell: (r) => r.row, numeric: true, nowrap: true },
    { id: 'name', header: t('name'), cell: (r) => r.name },
    { id: 'email', header: t('email'), cell: (r) => r.email },
    { id: 'source', header: t('source'), cell: () => tSheet('spreadsheet') },
    { id: 'flags', header: t('flags'), cell: flagsCell },
    { id: 'cv', header: t('cv'), cell: (r) => t(`cvState.${r.cv}`), nowrap: true },
  ];
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-card text-text">{t('title')}</h3>
      <DataTable
        caption={
          onJob
            ? t('captionOnJob', { count: people.length, onJob, submitted })
            : t('caption', { count: people.length, submitted })
        }
        columns={columns}
        stackBelow={{
          title: 'name',
          sortLabel: tCards('sortLabel'),
          ascendingLabel: tCards('ascending'),
          descendingLabel: tCards('descending'),
        }}
        rows={usable}
        getRowId={(r) => String(r.row)}
        emptyMessage={t('nobody')}
      />
      {notes.length > 0 && (
        <section aria-labelledby="sheet-notes" className="flex flex-col gap-2">
          <h4 id="sheet-notes" className="text-meta font-bold text-text">
            {t('notes')}
          </h4>
          <ul className="flex flex-col gap-1">
            {notes.map(({ row, message }) => (
              <li key={row} className="text-body text-text">
                {t('noteRow', { row })} {message}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(asks.length > 0 || p.changedRows.length > 0) && (
        <RowChoices asks={asks} joins={p.view.joins ?? {}} changed={p.changedRows} onAnswer={p.onAnswer} />
      )}
      {usable.length > 0 ? (
        <PreviewBanner
          title={t('previewTitle', { count: people.length, title: p.jobTitle })}
          confirmLabel={t('submit', { count: people.length })}
          pendingLabel={t('adding')}
          confirmDisabled={!p.confirmed || unanswered.length > 0 || people.length === 0}
          cancelLabel={tSheet('another')}
          errorMessage={t('error')}
          onConfirm={p.onAdd}
          onCancel={p.onStartOver}
        >
          <Checkbox
            checked={p.confirmed}
            onChange={(event) => p.onConfirmedChange(event.target.checked)}
            label={tc(RIGHT_TO_PROCESS_KEY, { title: p.jobTitle })}
          />
          {(unanswered.length > 0 || people.length === 0) && (
            <p className="text-meta text-text-2">
              {people.length === 0
                ? t('everyoneSkipped')
                : t('choiceNeeded', { count: unanswered.length, rows: unanswered.join(t('listSeparator')) })}
            </p>
          )}
        </PreviewBanner>
      ) : (
        <div>
          <Button onClick={p.onStartOver}>{tSheet('another')}</Button>
        </div>
      )}
    </div>
  );
}
